import type { FastifyPluginAsync } from 'fastify'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { restaurants } from '../../db/schema.js'
import { fail, ok } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { SUPPORTED_CURRENCIES } from '../../lib/currency.js'
import { requireAdmin } from '../../lib/roles.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import { sendTelegramSimple } from '../../lib/telegram.js'

const updateBusinessBody = z.object({
  currencyCode: z.enum(SUPPORTED_CURRENCIES).optional(),
  currencyLocale: z.string().min(2).max(20).optional(),
})

const updateTelegramBody = z.object({
  enabled: z.boolean().optional(),
  chatId: z.string().max(64).optional(),
  notifyVoidItem: z.boolean().optional(),
  botToken: z.string().max(200).optional(),
})

const settingsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.get('/business', async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const [row] = await db
      .select({
        id: restaurants.id,
        name: restaurants.name,
        currency: restaurants.currency,
        currencyLocale: restaurants.currencyLocale,
      })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1)
    if (!row) return fail(reply, 'Restaurant not found', 404)
    return ok(reply, {
      currencyCode: row.currency,
      currencyLocale: row.currencyLocale,
    })
  })

  app.put('/business', { preHandler: requireAdmin }, async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const parsed = updateBusinessBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const { currencyCode, currencyLocale } = parsed.data
    if (!currencyCode && !currencyLocale) {
      return fail(reply, 'Se requiere currencyCode o currencyLocale', 400)
    }
    const update: { currency?: string; currencyLocale?: string } = {}
    if (currencyCode) update.currency = currencyCode
    if (currencyLocale) update.currencyLocale = currencyLocale
    const [row] = await db
      .update(restaurants)
      .set(update)
      .where(eq(restaurants.id, restaurantId))
      .returning()
    if (!row) return fail(reply, 'Restaurant not found', 404)
    return ok(reply, {
      currencyCode: row.currency,
      currencyLocale: row.currencyLocale,
    })
  })

  /* ─────────────────── TELEGRAM ─────────────────── */

  app.get('/telegram', async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const [row] = await db
      .select({
        telegramEnabled: restaurants.telegramEnabled,
        telegramBotToken: restaurants.telegramBotToken,
        telegramChatId: restaurants.telegramChatId,
        telegramNotifyVoidItem: restaurants.telegramNotifyVoidItem,
      })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1)
    if (!row) return fail(reply, 'Restaurant not found', 404)
    const token = row.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN ?? null
    return ok(reply, {
      enabled: row.telegramEnabled,
      chatId: row.telegramChatId ?? process.env.TELEGRAM_MANAGER_CHAT_ID ?? null,
      notifyVoidItem: row.telegramNotifyVoidItem,
      botTokenConfigured: Boolean(token),
      botTokenPreview: token ? token.slice(0, 4) : null,
    })
  })

  app.put('/telegram', { preHandler: requireAdmin }, async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const parsed = updateTelegramBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const { enabled, chatId, notifyVoidItem, botToken } = parsed.data

    // Validate: if enabling, need chatId and a token (new or existing)
    const willEnable = enabled === true
    if (willEnable) {
      const [current] = await db
        .select({ telegramBotToken: restaurants.telegramBotToken })
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId))
        .limit(1)
      const resolvedToken = (botToken?.trim() || null) ?? current?.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN ?? null
      const resolvedChatId = chatId?.trim() || null
      if (!resolvedToken) {
        return fail(reply, 'Se requiere botToken para activar Telegram', 400, 'MISSING_TOKEN')
      }
      if (!resolvedChatId) {
        return fail(reply, 'Se requiere chatId para activar Telegram', 400, 'MISSING_CHAT_ID')
      }
    }

    type TelegramUpdate = {
      telegramEnabled?: boolean
      telegramChatId?: string
      telegramNotifyVoidItem?: boolean
      telegramBotToken?: string
    }
    const update: TelegramUpdate = {}
    if (enabled !== undefined) update.telegramEnabled = enabled
    if (chatId !== undefined) update.telegramChatId = chatId.trim()
    if (notifyVoidItem !== undefined) update.telegramNotifyVoidItem = notifyVoidItem
    if (botToken !== undefined && botToken.trim() !== '') {
      update.telegramBotToken = botToken.trim()
    }

    if (Object.keys(update).length === 0) {
      return fail(reply, 'Nada que actualizar', 400)
    }

    const [row] = await db
      .update(restaurants)
      .set(update)
      .where(eq(restaurants.id, restaurantId))
      .returning()
    if (!row) return fail(reply, 'Restaurant not found', 404)

    const token = row.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN ?? null
    return ok(reply, {
      enabled: row.telegramEnabled,
      chatId: row.telegramChatId ?? process.env.TELEGRAM_MANAGER_CHAT_ID ?? null,
      notifyVoidItem: row.telegramNotifyVoidItem,
      botTokenConfigured: Boolean(token),
      botTokenPreview: token ? token.slice(0, 4) : null,
    })
  })

  app.post('/telegram/test', { preHandler: requireAdmin }, async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const [row] = await db
      .select({
        telegramEnabled: restaurants.telegramEnabled,
        telegramBotToken: restaurants.telegramBotToken,
        telegramChatId: restaurants.telegramChatId,
      })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1)
    if (!row) return fail(reply, 'Restaurant not found', 404)

    if (!row.telegramEnabled) {
      return fail(reply, 'Telegram está desactivado para este restaurante', 400, 'TELEGRAM_DISABLED')
    }

    const token = row.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN ?? null
    const chatId = row.telegramChatId ?? process.env.TELEGRAM_MANAGER_CHAT_ID ?? null

    if (!token) return fail(reply, 'Bot token no configurado', 400, 'MISSING_TOKEN')
    if (!chatId) return fail(reply, 'Chat ID no configurado', 400, 'MISSING_CHAT_ID')

    const result = await sendTelegramSimple(token, chatId, '✅ <b>Mensaje de prueba</b>\n\nConexión con Bar POS verificada correctamente.')
    if (!result.ok) {
      return fail(reply, result.error ?? 'Error al enviar mensaje de prueba', 502, 'TELEGRAM_ERROR')
    }
    return ok(reply, { sent: true })
  })
}

export default settingsRoutes
