import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok, okPaginated } from '../../lib/reply.js'
import { requireAdmin } from '../../lib/roles.js'
import { zodMessage } from '../../lib/zod-error.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './waiters.service.js'

const createBody = z.object({
  name: z.string().min(1),
  code: z.string().min(1).max(10),
  pin: z.string().regex(/^\d{4}$/, 'PIN debe ser exactamente 4 dígitos'),
})

const updateBody = z.object({
  name: z.string().min(1).optional(),
  code: z.string().min(1).max(10).optional(),
})

const resetPinBody = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN debe ser exactamente 4 dígitos'),
})

const waitersRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.get<{ Querystring: { limit?: string; offset?: string } }>('/', async (req, reply) => {
    const limit = req.query.limit ? Math.min(Number(req.query.limit), 200) : undefined
    const offset = req.query.offset ? Number(req.query.offset) : 0
    const result = await svc.listWaiters(restaurantIdFromRequest(req), { limit, offset })
    return okPaginated(reply, result.items, result.total, limit ?? result.total, offset)
  })

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const row = await svc.getWaiterById(restaurantIdFromRequest(req), id)
    if (!row) return fail(reply, 'Waiter not found', 404)
    return ok(reply, row)
  })

  app.post('/', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = createBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const result = await svc.createWaiter(restaurantIdFromRequest(req), parsed.data)
    if ('error' in result) return fail(reply, `El código "${parsed.data.code}" ya está en uso`, 409, 'CONFLICT')
    return ok(reply, result.waiter, 201)
  })

  app.put<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = updateBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const result = await svc.updateWaiter(restaurantIdFromRequest(req), id, parsed.data)
    if ('error' in result) {
      if (result.error === 'code_taken') return fail(reply, 'El código ya está en uso', 409, 'CONFLICT')
      return fail(reply, 'Waiter not found', 404)
    }
    return ok(reply, result.waiter)
  })

  app.patch<{ Params: { id: string } }>('/:id/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const row = await svc.toggleWaiter(restaurantIdFromRequest(req), id)
    if (!row) return fail(reply, 'Waiter not found', 404)
    return ok(reply, row)
  })

  app.post<{ Params: { id: string } }>('/:id/reset-pin', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = resetPinBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const result = await svc.resetPin(restaurantIdFromRequest(req), id, parsed.data.pin)
    if ('error' in result) {
      if (result.error === 'not_found') return fail(reply, 'Waiter not found', 404)
      if (result.error === 'pin_in_use') return fail(reply, 'Este PIN ya está en uso', 409, 'CONFLICT')
      return fail(reply, 'Error', 400)
    }
    return ok(reply, { updated: true })
  })
}

export default waitersRoutes
