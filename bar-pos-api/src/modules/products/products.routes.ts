import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok, okPaginated } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { requireAdmin } from '../../lib/roles.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './products.service.js'

const imageUrlField = z
  .string()
  .url()
  .refine((v) => v.startsWith('http://') || v.startsWith('https://'), {
    message: 'imageUrl must be http or https',
  })
  .nullable()
  .optional()

const createBody = z.object({
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  name: z.string().min(1),
  price: z.coerce.number().nonnegative().optional(),
  imageUrl: imageUrlField,
})

const updateBody = z.object({
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  name: z.string().min(1).optional(),
  price: z.coerce.number().nonnegative().optional(),
  imageUrl: imageUrlField,
})

const productsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.get<{ Querystring: { categoryId?: string; limit?: string; offset?: string } }>('/', async (req, reply) => {
    const raw = req.query.categoryId
    let categoryId: number | undefined
    if (raw !== undefined && raw !== '') {
      categoryId = Number(raw)
      if (!Number.isInteger(categoryId)) return fail(reply, 'Invalid categoryId', 400)
    }
    const limit = req.query.limit ? Math.min(Number(req.query.limit), 500) : undefined
    const offset = req.query.offset ? Number(req.query.offset) : 0
    const result = await svc.listProducts(restaurantIdFromRequest(req), { categoryId, limit, offset })
    return okPaginated(reply, result.items, result.total, limit ?? result.total, offset)
  })

  app.get<{ Params: { id: string } }>('/:id/measures', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const tid = restaurantIdFromRequest(req)
    const product = await svc.getProductById(tid, id)
    if (!product) return fail(reply, 'Product not found', 404)
    const measures = await svc.listMeasuresForProduct(tid, id)
    return ok(reply, measures)
  })

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const row = await svc.getProductById(restaurantIdFromRequest(req), id)
    if (!row) return fail(reply, 'Product not found', 404)
    return ok(reply, row)
  })

  app.post('/', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = createBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const row = await svc.createProduct(restaurantIdFromRequest(req), parsed.data)
    if (!row) return fail(reply, 'Categoría no encontrada', 404)
    return ok(reply, row, 201)
  })

  app.put<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = updateBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const row = await svc.updateProduct(restaurantIdFromRequest(req), id, parsed.data)
    if (!row) return fail(reply, 'Product not found', 404)
    return ok(reply, row)
  })

  app.patch<{ Params: { id: string } }>('/:id/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const row = await svc.toggleProductActive(restaurantIdFromRequest(req), id)
    if (!row) return fail(reply, 'Product not found', 404)
    return ok(reply, row)
  })

  app.post('/import', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = z.object({
      products: z.array(z.object({
        name: z.string().min(1),
        categoryId: z.coerce.number().int().positive().nullable().optional(),
        price: z.coerce.number().nonnegative().optional(),
      })).min(1).max(500),
    }).safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const result = await svc.importProducts(restaurantIdFromRequest(req), parsed.data.products)
    return ok(reply, result, 201)
  })

  app.delete<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const result = await svc.deleteProduct(restaurantIdFromRequest(req), id)
    if (!result.ok) {
      if (result.reason === 'not_found') return fail(reply, 'Product not found', 404)
      return fail(reply, 'El producto tiene ítems en órdenes abiertas', 409, 'CONFLICT')
    }
    return ok(reply, { deleted: true })
  })
}

export default productsRoutes
