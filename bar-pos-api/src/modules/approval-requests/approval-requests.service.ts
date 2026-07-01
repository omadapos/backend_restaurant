import { createHash, randomBytes } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  approvalRequests,
  orderItems,
  orders,
  users,
  waiters,
} from '../../db/schema.js'
import { sendApprovalNotification } from '../../lib/notify.js'
import type { ApprovalChannel } from '../../lib/notify.js'
import { recalcOrderTotals } from '../orders/orders.service.js'

export type ActionType = 'comp_item' | 'void_item'

const SUPPORTED_ACTIONS: ReadonlySet<string> = new Set<ActionType>([
  'comp_item',
  'void_item',
])

const VALID_COMP_TYPES = new Set([
  'customer_comp',
  'owner_comp',
  'staff_comp',
  'service_recovery',
  'promotion',
])

export function isSupportedAction(v: string): v is ActionType {
  return SUPPORTED_ACTIONS.has(v)
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}


export async function createApprovalRequest(params: {
  tenantId: number
  restaurantId: number
  orderId: number | null
  orderItemId: number | null
  requestedByUserId: number | null
  requestedByWaiterId: number | null
  actionType: ActionType
  payload: Record<string, unknown>
  reason: string
  currency?: string
}) {
  const token = randomBytes(32).toString('hex')
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000)

  let tableName: string | null = null
  let productName: string | null = null
  let quantity: number | null = null
  let amount: number | null = null
  let waiterName = 'Desconocido'

  if (params.orderId != null) {
    const [order] = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.id, params.orderId),
          eq(orders.restaurantId, params.restaurantId),
        ),
      )
      .limit(1)
    if (order) tableName = order.tableName
  }

  if (params.orderItemId != null) {
    const [item] = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.id, params.orderItemId))
      .limit(1)
    if (item) {
      productName = item.productName
      const qty =
        typeof params.payload.quantity === 'number'
          ? params.payload.quantity
          : (item.quantity ?? 1)
      quantity = qty
      amount = item.unitPrice * qty
    }
  }

  if (params.requestedByWaiterId != null) {
    const [w] = await db
      .select()
      .from(waiters)
      .where(eq(waiters.id, params.requestedByWaiterId))
      .limit(1)
    if (w) waiterName = w.name
  } else if (params.requestedByUserId != null) {
    const [u] = await db
      .select()
      .from(users)
      .where(eq(users.id, params.requestedByUserId))
      .limit(1)
    if (u) waiterName = u.username
  }

  const publicUrl = (
    process.env.PUBLIC_APP_URL ?? 'https://barpos.omadapos.com'
  ).replace(/\/$/, '')

  const approveUrl = `${publicUrl}/a/${token}`
  const rejectUrl = `${publicUrl}/r/${token}`

  const [row] = await db
    .insert(approvalRequests)
    .values({
      tenantId: params.tenantId,
      restaurantId: params.restaurantId,
      orderId: params.orderId,
      orderItemId: params.orderItemId,
      requestedByUserId: params.requestedByUserId,
      requestedByWaiterId: params.requestedByWaiterId,
      actionType: params.actionType,
      payloadJson: JSON.stringify(params.payload),
      reason: params.reason,
      status: 'pending',
      tokenHash,
      expiresAt,
    })
    .returning()

  const notifyResult = await sendApprovalNotification({
    tableName,
    waiterName,
    actionType: params.actionType,
    productName,
    quantity,
    amount,
    reason: params.reason,
    approveUrl,
    rejectUrl,
    currency: params.currency,
    restaurantId: params.restaurantId,
  })

  if (!notifyResult.ok) {
    const errorKey = notifyResult.channel === 'telegram' ? 'telegramError' : 'whatsappError'
    await db
      .update(approvalRequests)
      .set({
        status: 'failed',
        resultJson: JSON.stringify({ [errorKey]: notifyResult.error }),
        updatedAt: new Date(),
      })
      .where(eq(approvalRequests.id, row!.id))

    return {
      ok: false as const,
      id: row!.id,
      channel: notifyResult.channel,
      notifyError: notifyResult.error,
    }
  }

  return {
    ok: true as const,
    id: row!.id,
    status: 'pending' as const,
    expiresAt: expiresAt.toISOString(),
  }
}

export async function getApprovalRequest(restaurantId: number, id: number) {
  const [row] = await db
    .select()
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.id, id),
        eq(approvalRequests.restaurantId, restaurantId),
      ),
    )
    .limit(1)

  if (!row) return null

  return {
    id: row.id,
    status: row.status,
    result: row.resultJson ? (JSON.parse(row.resultJson) as unknown) : null,
  }
}

export async function resolveByToken(
  token: string,
  decision: 'approved' | 'rejected',
): Promise<{
  outcome:
    | 'approved'
    | 'rejected'
    | 'expired'
    | 'already_processed'
    | 'not_found'
  message: string
}> {
  const tokenHash = hashToken(token)

  const [row] = await db
    .select()
    .from(approvalRequests)
    .where(eq(approvalRequests.tokenHash, tokenHash))
    .limit(1)

  if (!row) return { outcome: 'not_found', message: 'Solicitud no encontrada' }

  if (row.status !== 'pending') {
    return { outcome: 'already_processed', message: 'Solicitud ya procesada' }
  }

  const now = new Date()
  if (now > row.expiresAt) {
    await db
      .update(approvalRequests)
      .set({ status: 'expired', decidedAt: now, updatedAt: now })
      .where(eq(approvalRequests.id, row.id))
    return { outcome: 'expired', message: 'Solicitud vencida' }
  }

  const phone = process.env.APPROVAL_MANAGER_PHONE ?? null

  if (decision === 'rejected') {
    await db
      .update(approvalRequests)
      .set({
        status: 'rejected',
        decidedAt: now,
        decidedByPhone: phone,
        updatedAt: now,
      })
      .where(eq(approvalRequests.id, row.id))
    return { outcome: 'rejected', message: 'Rechazado correctamente' }
  }

  // decision === 'approved' — execute action; payload is not modifiable here
  const payload = JSON.parse(row.payloadJson) as Record<string, unknown>
  const actionResult = await executeAction(row.actionType, {
    restaurantId: row.restaurantId,
    orderId: row.orderId,
    orderItemId: row.orderItemId,
    approvalRequestId: row.id,
    payload,
  })

  if (!actionResult.ok) {
    await db
      .update(approvalRequests)
      .set({
        status: 'failed',
        decidedAt: now,
        decidedByPhone: phone,
        resultJson: JSON.stringify({ error: actionResult.error }),
        updatedAt: now,
      })
      .where(eq(approvalRequests.id, row.id))
    return {
      outcome: 'approved',
      message: `Aprobado pero la acción falló: ${actionResult.error}`,
    }
  }

  await db
    .update(approvalRequests)
    .set({
      status: 'approved',
      decidedAt: now,
      decidedByPhone: phone,
      resultJson: JSON.stringify(actionResult.result),
      updatedAt: now,
    })
    .where(eq(approvalRequests.id, row.id))

  return { outcome: 'approved', message: 'Aprobado correctamente' }
}

async function executeAction(
  actionType: string,
  ctx: {
    restaurantId: number
    orderId: number | null
    orderItemId: number | null
    approvalRequestId: number
    payload: Record<string, unknown>
  },
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const actor = process.env.APPROVAL_MANAGER_PHONE ?? 'jefe'

  switch (actionType) {
    case 'void_item': {
      if (!ctx.orderItemId) {
        return { ok: false, error: 'void_item requiere orderItemId' }
      }

      const now = new Date()
      const voidReason =
        typeof ctx.payload.reason === 'string'
          ? ctx.payload.reason
          : 'Aprobado por jefe'

      type VoidTxResult =
        | { error: 'item_not_found' | 'already_voided' | 'item_not_sent' }
        | { ok: true; orderId: number | null }

      const txResult = await db.transaction(async (tx): Promise<VoidTxResult> => {
        const [item] = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.id, ctx.orderItemId!))
          .limit(1)
        if (!item) return { error: 'item_not_found' }
        if (item.status === 'voided') return { error: 'already_voided' }
        if (item.status !== 'sent') return { error: 'item_not_sent' }

        await tx
          .update(orderItems)
          .set({
            status: 'voided',
            voidedAt: now,
            voidedBy: actor,
            voidReason,
            approvalRequestId: ctx.approvalRequestId,
          })
          .where(eq(orderItems.id, item.id))

        return { ok: true, orderId: item.orderId }
      })

      if ('error' in txResult) {
        return { ok: false, error: txResult.error }
      }

      const resolvedOrderId = ctx.orderId ?? txResult.orderId
      if (resolvedOrderId != null) {
        await recalcOrderTotals(ctx.restaurantId, resolvedOrderId)
      }

      return { ok: true, result: { voided: true, voidReason } }
    }

    case 'comp_item': {
      if (!ctx.orderItemId) {
        return { ok: false, error: 'comp_item requiere orderItemId' }
      }

      const compType =
        typeof ctx.payload.type === 'string' && VALID_COMP_TYPES.has(ctx.payload.type)
          ? ctx.payload.type
          : 'owner_comp'

      const now = new Date()

      type CompTxResult =
        | { error: 'item_not_found' | 'item_voided' | 'item_not_sent' | 'already_comped' }
        | { ok: true; orderId: number | null }

      const txResult = await db.transaction(async (tx): Promise<CompTxResult> => {
        const [item] = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.id, ctx.orderItemId!))
          .limit(1)
        if (!item) return { error: 'item_not_found' }
        if (item.status === 'voided') return { error: 'item_voided' }
        if (item.status !== 'sent') return { error: 'item_not_sent' }
        if (item.compType) return { error: 'already_comped' }

        await tx
          .update(orderItems)
          .set({
            compType,
            compedAt: now,
            compedBy: actor,
            approvalRequestId: ctx.approvalRequestId,
          })
          .where(eq(orderItems.id, item.id))

        return { ok: true, orderId: item.orderId }
      })

      if ('error' in txResult) {
        return { ok: false, error: txResult.error }
      }

      const resolvedOrderId = ctx.orderId ?? txResult.orderId
      if (resolvedOrderId != null) {
        await recalcOrderTotals(ctx.restaurantId, resolvedOrderId)
      }

      return { ok: true, result: { comped: true, compType } }
    }

    default:
      return {
        ok: false,
        error: `Tipo de acción desconocido: ${actionType}`,
      }
  }
}
