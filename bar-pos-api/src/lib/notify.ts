import { sendApprovalWhatsApp } from './whatsapp.js'
import { sendTelegramApproval } from './telegram.js'
import { formatCurrencyAmount } from './currency.js'

export type ApprovalChannel = 'telegram' | 'whatsapp'

export type NotifyResult =
  | { ok: true; channel: ApprovalChannel }
  | { ok: false; channel: ApprovalChannel; error: string }

export type ApprovalMessageOpts = {
  tableName: string | null
  waiterName: string
  actionType: string
  productName: string | null
  quantity: number | null
  amount: number | null
  reason: string
  approveUrl: string
  rejectUrl: string
  currency?: string
  restaurantId?: number
}

function envChannel(): ApprovalChannel {
  const explicit = (process.env.APPROVAL_CHANNEL ?? '').toLowerCase().trim()
  if (explicit === 'telegram') return 'telegram'
  if (explicit === 'whatsapp') return 'whatsapp'
  return process.env.TELEGRAM_BOT_TOKEN ? 'telegram' : 'whatsapp'
}

function actionLabel(actionType: string): string {
  if (actionType === 'comp_item') return 'Cortesía de ítem'
  if (actionType === 'void_item') return 'Anulación de ítem'
  return actionType
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function buildTelegramText(opts: ApprovalMessageOpts): string {
  const currency = opts.currency ?? process.env.CURRENCY_CODE ?? 'COP'
  return [
    '🔔 <b>Solicitud de aprobación</b>',
    '',
    `Mesa: ${esc(opts.tableName ?? 'Ticket directo')}`,
    `Mesero: ${esc(opts.waiterName)}`,
    `Acción: ${esc(actionLabel(opts.actionType))}`,
    ...(opts.productName ? [`Producto: ${esc(opts.productName)}`] : []),
    ...(opts.quantity != null ? [`Cantidad: ${opts.quantity}`] : []),
    ...(opts.amount != null ? [`Monto: ${formatCurrencyAmount(opts.amount, currency)}`] : []),
    `Motivo: ${esc(opts.reason)}`,
    '',
    '<i>Expira en 5 minutos. Usa los botones para responder.</i>',
  ].join('\n')
}

function buildWhatsAppText(opts: ApprovalMessageOpts): string {
  const currency = opts.currency ?? process.env.CURRENCY_CODE ?? 'COP'
  return [
    '🔔 *Solicitud de aprobación*',
    '',
    `Mesa: ${opts.tableName ?? 'Ticket directo'}`,
    `Mesero: ${opts.waiterName}`,
    `Acción: ${actionLabel(opts.actionType)}`,
    ...(opts.productName ? [`Producto: ${opts.productName}`] : []),
    ...(opts.quantity != null ? [`Cantidad: ${opts.quantity}`] : []),
    ...(opts.amount != null ? [`Monto: ${formatCurrencyAmount(opts.amount, currency)}`] : []),
    `Motivo: ${opts.reason}`,
    '',
    `✅ Aprobar: ${opts.approveUrl}`,
    `❌ Rechazar: ${opts.rejectUrl}`,
    '',
    '_Expira en 5 minutos._',
  ].join('\n')
}

async function sendViaTelegram(
  token: string,
  chatId: string,
  opts: ApprovalMessageOpts,
): Promise<NotifyResult> {
  const text = buildTelegramText(opts)
  const result = await sendTelegramApproval(text, opts.approveUrl, opts.rejectUrl, { token, chatId })
  return result.ok
    ? { ok: true, channel: 'telegram' }
    : { ok: false, channel: 'telegram', error: result.error ?? 'Error enviando Telegram' }
}

async function sendViaWhatsApp(opts: ApprovalMessageOpts): Promise<NotifyResult> {
  const text = buildWhatsAppText(opts)
  const result = await sendApprovalWhatsApp(text)
  return result.ok
    ? { ok: true, channel: 'whatsapp' }
    : { ok: false, channel: 'whatsapp', error: result.error ?? 'Error enviando WhatsApp' }
}

export async function sendApprovalNotification(
  opts: ApprovalMessageOpts,
): Promise<NotifyResult> {
  // DB-first: when restaurantId is provided, DB settings are authoritative.
  // Env vars are only used as credentials fallback, never to override DB enable flags.
  if (opts.restaurantId != null) {
    const { db } = await import('../db/index.js')
    const { restaurants } = await import('../db/schema.js')
    const { eq } = await import('drizzle-orm')
    const [row] = await db
      .select({
        telegramEnabled: restaurants.telegramEnabled,
        telegramBotToken: restaurants.telegramBotToken,
        telegramChatId: restaurants.telegramChatId,
        telegramNotifyVoidItem: restaurants.telegramNotifyVoidItem,
      })
      .from(restaurants)
      .where(eq(restaurants.id, opts.restaurantId))
      .limit(1)

    if (row) {
      // DB disabled — skip silently, don't mark approval as failed
      if (!row.telegramEnabled) return { ok: true, channel: 'telegram' }

      // Per-action flag: skip void_item notifications when disabled in DB
      if (opts.actionType === 'void_item' && !row.telegramNotifyVoidItem) {
        return { ok: true, channel: 'telegram' }
      }

      // Telegram enabled in DB — resolve credentials (DB first, env as fallback)
      const token = row.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN ?? null
      const chatId = row.telegramChatId ?? process.env.TELEGRAM_MANAGER_CHAT_ID ?? null
      if (!token || !chatId) {
        return { ok: false, channel: 'telegram', error: 'Telegram no configurado (token o chatId faltante)' }
      }
      return sendViaTelegram(token, chatId, opts)
    }
  }

  // No DB config available — fall back to env-based channel decision
  const channel = envChannel()
  if (channel === 'telegram') {
    const token = process.env.TELEGRAM_BOT_TOKEN ?? null
    const chatId = process.env.TELEGRAM_MANAGER_CHAT_ID ?? null
    if (!token || !chatId) {
      return { ok: false, channel, error: 'Telegram no configurado. Variables requeridas: TELEGRAM_BOT_TOKEN, TELEGRAM_MANAGER_CHAT_ID' }
    }
    return sendViaTelegram(token, chatId, opts)
  }

  return sendViaWhatsApp(opts)
}
