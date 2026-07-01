import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { requireAdmin } from '../../lib/roles.js'
import { restaurantIdFromRequest } from '../../lib/tenant.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './reports.service.js'

const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
  .refine((s) => !isNaN(new Date(s).getTime()), { message: 'Fecha inválida' })

const rl = {
  config: {
    rateLimit: {
      max: 30,
      timeWindow: '1 minute',
      errorResponseBuilder: () => ({ success: false, error: 'Demasiadas consultas. Espera 1 minuto.' }),
    },
  },
}

const reportsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)
  app.addHook('preHandler', requireAdmin)

  app.get<{ Querystring: { from?: string; to?: string } }>('/summary', rl, async (req, reply) => {
    const q = z.object({ from: dateStr, to: dateStr }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.summary(restaurantIdFromRequest(req), q.data.from, q.data.to)
    if ('error' in data && data.error === 'invalid_range') return fail(reply, 'Invalid or inverted date range', 400)
    return ok(reply, data)
  })

  app.get<{ Querystring: { from?: string; to?: string } }>('/by-category', rl, async (req, reply) => {
    const q = z.object({ from: dateStr, to: dateStr }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.byCategory(restaurantIdFromRequest(req), q.data.from, q.data.to)
    if (Array.isArray(data)) return ok(reply, data)
    return fail(reply, 'Invalid or inverted date range', 400)
  })

  app.get<{ Querystring: { from?: string; to?: string; categoryId?: string } }>('/by-product', rl, async (req, reply) => {
    const q = z.object({ from: dateStr, to: dateStr, categoryId: z.coerce.number().int().positive().optional() }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.byProduct(restaurantIdFromRequest(req), q.data.from, q.data.to, q.data.categoryId)
    if (Array.isArray(data)) return ok(reply, data)
    if (data.error === 'invalid_range') return fail(reply, 'Invalid or inverted date range', 400)
    return fail(reply, 'Category not found', 404)
  })

  app.get<{ Querystring: { from?: string; to?: string } }>('/by-table', rl, async (req, reply) => {
    const q = z.object({ from: dateStr, to: dateStr }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.byTable(restaurantIdFromRequest(req), q.data.from, q.data.to)
    if (Array.isArray(data)) return ok(reply, data)
    return fail(reply, 'Invalid or inverted date range', 400)
  })

  app.get<{ Querystring: { from?: string; to?: string } }>('/by-waiter', rl, async (req, reply) => {
    const q = z.object({ from: dateStr, to: dateStr }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.byWaiter(restaurantIdFromRequest(req), q.data.from, q.data.to)
    if (Array.isArray(data)) return ok(reply, data)
    return fail(reply, 'Invalid or inverted date range', 400)
  })

  app.get<{ Querystring: { from?: string; to?: string } }>('/by-payment-method', rl, async (req, reply) => {
    const q = z.object({ from: dateStr, to: dateStr }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.byPaymentMethod(restaurantIdFromRequest(req), q.data.from, q.data.to)
    if (Array.isArray(data)) return ok(reply, data)
    return fail(reply, 'Invalid or inverted date range', 400)
  })

  app.get<{ Querystring: { date?: string } }>('/by-hour', rl, async (req, reply) => {
    const q = z.object({ date: dateStr }).safeParse(req.query)
    if (!q.success) return fail(reply, q.error.message, 400, 'VALIDATION_ERROR')
    const data = await svc.byHour(restaurantIdFromRequest(req), q.data.date)
    if (Array.isArray(data)) return ok(reply, data)
    return fail(reply, 'Invalid date', 400)
  })
}

export default reportsRoutes
