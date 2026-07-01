import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { requireShiftStaff } from '../../lib/roles.js'
import { restaurantIdFromRequest, currencyFromRequest, type JwtUserPayload } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './shifts.service.js'

const openBody = z.object({
  openingCash: z.coerce.number().nonnegative().default(0),
})

const closeBody = z.object({
  closingCash: z.coerce.number().nonnegative().default(0),
  notes: z.string().max(500).optional(),
})

const shiftsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)
  app.addHook('preHandler', requireShiftStaff)

  app.post('/open', async (req, reply) => {
    const parsed = openBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, parsed.error.message, 400, 'VALIDATION_ERROR')
    const user = req.user as JwtUserPayload
    const result = await svc.openShift(
      restaurantIdFromRequest(req),
      user.id,
      user.username,
      parsed.data.openingCash,
    )
    if ('error' in result) return fail(reply, 'Ya hay un turno abierto', 409, 'CONFLICT')
    return ok(reply, result.shift, 201)
  })

  app.post('/close', async (req, reply) => {
    const parsed = closeBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, parsed.error.message, 400, 'VALIDATION_ERROR')
    const user = req.user as JwtUserPayload
    const result = await svc.closeShift(
      restaurantIdFromRequest(req),
      user.id,
      user.username,
      parsed.data.closingCash,
      parsed.data.notes,
      currencyFromRequest(req),
    )
    if ('error' in result) {
      if (result.error === 'open_orders') {
        return fail(
          reply,
          'No puedes cerrar el turno mientras haya órdenes abiertas. Cobra o cancélalas primero.',
          409,
          'OPEN_ORDERS',
          { openOrders: result.openOrders },
        )
      }
      return fail(reply, 'No hay turno abierto', 409, 'NO_OPEN_SHIFT')
    }
    return ok(reply, result.summary)
  })

  app.get('/current', async (req, reply) => {
    const shift = await svc.getCurrentShift(restaurantIdFromRequest(req))
    return ok(reply, shift)
  })

  app.get<{ Params: { id: string } }>('/:id/summary', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const summary = await svc.getShiftSummary(restaurantIdFromRequest(req), id, currencyFromRequest(req))
    if (!summary) return fail(reply, 'Shift not found', 404)
    return ok(reply, summary)
  })
}

export default shiftsRoutes
