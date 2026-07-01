import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import type { JwtUserPayload } from '../../lib/tenant.js'
import { restaurantIdFromRequest, tenantIdFromRequest, currencyFromRequest } from '../../lib/tenant.js'
import { isWaiterRole } from '../../lib/roles.js'
import {
  createApprovalRequest,
  getApprovalRequest,
  isSupportedAction,
} from './approval-requests.service.js'

const createBody = z.object({
  actionType: z.string().min(1),
  orderId: z.number().int().positive().nullable().optional(),
  orderItemId: z.number().int().positive().nullable().optional(),
  quantity: z.number().int().positive().optional(),
  reason: z.string().min(1).max(500),
  payload: z.record(z.unknown()).optional().default({}),
})

const approvalRequestsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.post('/', async (req, reply) => {
    const parsed = createBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }

    const { actionType, orderId, orderItemId, quantity, reason, payload } =
      parsed.data

    if (!isSupportedAction(actionType)) {
      return fail(
        reply,
        `Tipo de acción no soportado: "${actionType}". Valores válidos: comp_item, void_item`,
        400,
        'VALIDATION_ERROR',
      )
    }

    const user = req.user as JwtUserPayload
    const tenantId = tenantIdFromRequest(req)
    const restaurantId = restaurantIdFromRequest(req)
    const isWaiter = isWaiterRole(user.role)

    const fullPayload: Record<string, unknown> = {
      ...payload,
      ...(quantity !== undefined ? { quantity } : {}),
    }

    const result = await createApprovalRequest({
      tenantId,
      restaurantId,
      orderId: orderId ?? null,
      orderItemId: orderItemId ?? null,
      requestedByUserId: isWaiter ? null : user.id,
      requestedByWaiterId: isWaiter ? user.id : null,
      actionType,
      payload: fullPayload,
      reason,
      currency: currencyFromRequest(req),
    })

    if (!result.ok) {
      const channelLabel = result.channel === 'telegram' ? 'Telegram' : 'WhatsApp'
      const code = result.channel === 'telegram' ? 'TELEGRAM_ERROR' : 'WHATSAPP_ERROR'
      return fail(
        reply,
        `Solicitud registrada pero ${channelLabel} no pudo enviarse: ${result.notifyError}`,
        502,
        code,
      )
    }

    return ok(
      reply,
      { id: result.id, status: result.status, expiresAt: result.expiresAt },
      201,
    )
  })

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) {
      return fail(reply, 'Invalid id', 400)
    }

    const restaurantId = restaurantIdFromRequest(req)
    const data = await getApprovalRequest(restaurantId, id)
    if (!data) return fail(reply, 'Solicitud no encontrada', 404)

    return ok(reply, data)
  })
}

export default approvalRequestsRoutes
