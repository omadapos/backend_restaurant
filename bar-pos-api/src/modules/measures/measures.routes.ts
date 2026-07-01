import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { requireAdmin } from '../../lib/roles.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './measures.service.js'

const createBody = z.object({
  productId: z.coerce.number().int().positive(),
  measureName: z.string().min(1),
  price: z.coerce.number().nonnegative(),
  sortOrder: z.coerce.number().int().optional(),
})

const updateBody = z.object({
  measureName: z.string().min(1).optional(),
  price: z.coerce.number().nonnegative().optional(),
  sortOrder: z.coerce.number().int().optional(),
})

const measuresRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.post('/', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = createBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const row = await svc.createMeasure(restaurantIdFromRequest(req), parsed.data)
    if (!row) return fail(reply, 'Product not found', 404)
    return ok(reply, row, 201)
  })

  app.get<{ Params: { productId: string } }>('/:productId', async (req, reply) => {
    const productId = Number(req.params.productId)
    if (!Number.isInteger(productId)) return fail(reply, 'Invalid productId', 400)
    const data = await svc.listByProductId(restaurantIdFromRequest(req), productId)
    return ok(reply, data)
  })

  app.put<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = updateBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const row = await svc.updateMeasure(restaurantIdFromRequest(req), id, parsed.data)
    if (!row) return fail(reply, 'Measure not found', 404)
    return ok(reply, row)
  })

  app.delete<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const del = await svc.deleteMeasure(restaurantIdFromRequest(req), id)
    if (!del) return fail(reply, 'Measure not found', 404)
    return ok(reply, { deleted: true })
  })
}

export default measuresRoutes
