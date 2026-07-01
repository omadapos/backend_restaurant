import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import {
  isWaiterRole,
  requireAdmin,
  requireAdminOrWaiterTableCreate,
  requireAdminOrWaiterTableNameUpdate,
} from '../../lib/roles.js'
import {
  type JwtUserPayload,
  restaurantIdFromRequest,
} from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './tables.service.js'

const TABLE_STATUSES = ['available', 'occupied', 'waiting-for-bill', 'dirty'] as const

const createBody = z.object({
  name: z.string().min(1),
  capacity: z.coerce.number().int().min(1).max(100).optional(),
})

const updateBody = z.object({
  name: z.string().min(1).optional(),
  capacity: z.coerce.number().int().min(1).max(100).optional(),
})

const tablesRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  app.get('/', async (req, reply) => {
    const data = await svc.listActiveTables(restaurantIdFromRequest(req))
    return ok(reply, data)
  })

  app.post(
    '/',
    { preHandler: requireAdminOrWaiterTableCreate },
    async (req, reply) => {
      const parsed = createBody.safeParse(req.body)
      if (!parsed.success) {
        return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
      }
      const row = await svc.createTable(
        restaurantIdFromRequest(req),
        parsed.data,
      )
      return ok(reply, row, 201)
    },
  )

  app.put<{ Params: { id: string } }>(
    '/:id',
    { preHandler: requireAdminOrWaiterTableNameUpdate },
    async (req, reply) => {
      const id = Number(req.params.id)
      if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
      const parsed = updateBody.safeParse(req.body)
      if (!parsed.success) {
        return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
      }
      const role = (req.user as JwtUserPayload | undefined)?.role
      const payload = isWaiterRole(role)
        ? { name: parsed.data.name }
        : parsed.data
      const row = await svc.updateTable(restaurantIdFromRequest(req), id, payload)
      if (!row) return fail(reply, 'Table not found', 404)
      return ok(reply, row)
    },
  )

  app.patch<{ Params: { id: string } }>('/:id/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const row = await svc.toggleTableActive(restaurantIdFromRequest(req), id)
    if (!row) return fail(reply, 'Table not found', 404)
    return ok(reply, row)
  })

  app.patch<{ Params: { id: string } }>('/:id/status', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = z.object({
      status: z.enum(TABLE_STATUSES),
    }).safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    const row = await svc.updateTableStatus(restaurantIdFromRequest(req), id, parsed.data.status)
    if (!row) return fail(reply, 'Table not found', 404)
    return ok(reply, row)
  })

  app.delete<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const result = await svc.deleteTableIfAllowed(restaurantIdFromRequest(req), id)
    if (!result.ok) {
      if (result.reason === 'open_orders') return fail(reply, 'La mesa tiene órdenes abiertas', 409, 'CONFLICT')
      return fail(reply, 'Table not found', 404)
    }
    return ok(reply, { deleted: true })
  })
}

export default tablesRoutes
