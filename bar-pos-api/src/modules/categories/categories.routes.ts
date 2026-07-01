import type { FastifyPluginAsync } from 'fastify'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { products } from '../../db/schema.js'
import { fail, ok } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { requireAdmin } from '../../lib/roles.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './categories.service.js'

const PRINT_STATIONS = ['bar', 'kitchen', 'none'] as const

const createBody = z.object({
  name: z.string().min(1),
  color: z.string().optional(),
  icon: z.string().optional(),
  sortOrder: z.coerce.number().int().optional(),
  isBottleCategory: z.boolean().optional(),
  printStation: z.enum(PRINT_STATIONS).optional(),
})

const updateBody = z.object({
  name: z.string().min(1).optional(),
  color: z.string().optional(),
  icon: z.string().optional(),
  sortOrder: z.coerce.number().int().optional(),
  isBottleCategory: z.boolean().optional(),
  printStation: z.enum(PRINT_STATIONS).optional(),
})

const categoriesRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.get('/', async (req, reply) => {
    const data = await svc.listActiveCategories(restaurantIdFromRequest(req))
    return ok(reply, data)
  })

  app.post('/', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = createBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const row = await svc.createCategory(restaurantIdFromRequest(req), parsed.data)
    return ok(reply, row, 201)
  })

  app.put<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = updateBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const row = await svc.updateCategory(restaurantIdFromRequest(req), id, parsed.data)
    if (!row) return fail(reply, 'Category not found', 404)
    return ok(reply, row)
  })

  app.patch<{ Params: { id: string } }>('/:id/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const row = await svc.toggleCategoryActive(restaurantIdFromRequest(req), id)
    if (!row) return fail(reply, 'Category not found', 404)
    return ok(reply, row)
  })

  app.delete<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const restaurantId = restaurantIdFromRequest(req)

    const cat = await svc.getCategoryById(restaurantId, id)
    if (!cat) return fail(reply, 'Category not found', 404)

    const [inUse] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.categoryId, id), eq(products.restaurantId, restaurantId)))
      .limit(1)
    if (inUse) return fail(reply, 'La categoría tiene productos asociados', 409, 'CONFLICT')

    await svc.deleteCategory(restaurantId, id)
    return ok(reply, { deleted: true })
  })
}

export default categoriesRoutes
