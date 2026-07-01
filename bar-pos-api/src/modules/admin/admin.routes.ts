/**
 * Rutas de administración — solo para usuarios con role = 'super' o 'admin'.
 *
 * Tenants (empresas):
 *   GET  /api/admin/tenants              → listar todos los tenants
 *   POST /api/admin/tenants              → crear tenant
 *   PUT  /api/admin/tenants/:id          → actualizar tenant
 *   PATCH /api/admin/tenants/:id/toggle  → activar/desactivar tenant
 *
 * Restaurants (locales dentro de un tenant):
 *   GET  /api/admin/restaurants                       → listar restaurantes del tenant del usuario
 *   POST /api/admin/restaurants                       → crear restaurante en el tenant del usuario
 *   PUT  /api/admin/restaurants/:id                   → actualizar restaurante
 *   PATCH /api/admin/restaurants/:id/toggle           → activar/desactivar restaurante
 *
 * Terminales POS:
 *   GET  /api/admin/terminals            → listar terminales del restaurante activo
 *   POST /api/admin/terminals            → crear terminal (genera appKey UUID automáticamente)
 *   PATCH /api/admin/terminals/:id/toggle → activar/desactivar terminal
 *   DELETE /api/admin/terminals/:id      → eliminar terminal (revocar acceso)
 *
 * Usuarios del panel (módulo `users.routes` bajo `/api/admin/users`):
 *   GET/POST /api/admin/users, GET/PUT/PATCH/DELETE …, POST …/password — ver users.routes.ts
 */
import type { FastifyPluginAsync } from 'fastify'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../db/index.js'
import { posTerminals, restaurants, tenants } from '../../db/schema.js'
import { fail, ok } from '../../lib/reply.js'
import { zodMessage } from '../../lib/zod-error.js'
import { normalizeTenantSlugInput, normalizeRestaurantSlugInput, tenantIdFromRequest, restaurantIdFromRequest } from '../../lib/tenant.js'
import { SUPPORTED_CURRENCIES } from '../../lib/currency.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'

const createTenantBody = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
})

const updateTenantBody = z.object({
  name: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
})

const CURRENCIES = SUPPORTED_CURRENCIES

const createRestaurantBody = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  currency: z.enum(CURRENCIES).default('COP'),
})

const updateRestaurantBody = z.object({
  name: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  currency: z.enum(CURRENCIES).optional(),
})

const adminRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  /* ─────────────────── TENANTS ─────────────────── */

  app.get('/tenants', async (req, reply) => {
    const user = req.user as import('../../lib/tenant.js').JwtUserPayload
    if (user?.role === 'super') {
      const rows = await db.select().from(tenants).orderBy(tenants.id)
      return ok(reply, rows)
    }
    const tenantId = tenantIdFromRequest(req)
    const rows = await db.select().from(tenants).where(eq(tenants.id, tenantId))
    return ok(reply, rows)
  })

  app.post('/tenants', async (req, reply) => {
    const user = req.user as import('../../lib/tenant.js').JwtUserPayload
    if (user?.role !== 'super') return fail(reply, 'No autorizado', 403)

    const parsed = createTenantBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const slug = normalizeTenantSlugInput(parsed.data.slug)
    const [existing] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, slug))
      .limit(1)
    if (existing) {
      return fail(reply, `Ya existe un tenant con slug "${slug}"`, 409, 'CONFLICT')
    }
    const [row] = await db
      .insert(tenants)
      .values({ name: parsed.data.name, slug, active: true })
      .returning()
    return ok(reply, row, 201)
  })

  app.put<{ Params: { id: string } }>('/tenants/:id', async (req, reply) => {
    const user = req.user as import('../../lib/tenant.js').JwtUserPayload
    if (user?.role !== 'super') return fail(reply, 'No autorizado', 403)

    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)

    const parsed = updateTenantBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }

    const update: { name?: string; slug?: string } = {}
    if (parsed.data.name !== undefined) update.name = parsed.data.name
    if (parsed.data.slug !== undefined) {
      update.slug = normalizeTenantSlugInput(parsed.data.slug)
    }

    const [row] = await db
      .update(tenants)
      .set(update)
      .where(eq(tenants.id, id))
      .returning()
    if (!row) return fail(reply, 'Tenant not found', 404)
    return ok(reply, row)
  })

  app.patch<{ Params: { id: string } }>('/tenants/:id/toggle', async (req, reply) => {
    const user = req.user as import('../../lib/tenant.js').JwtUserPayload
    if (user?.role !== 'super') return fail(reply, 'No autorizado', 403)

    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)

    const [current] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, id))
      .limit(1)
    if (!current) return fail(reply, 'Tenant not found', 404)

    const [row] = await db
      .update(tenants)
      .set({ active: !current.active })
      .where(eq(tenants.id, id))
      .returning()
    return ok(reply, row)
  })

  /* ─────────────────── RESTAURANTS ─────────────────── */

  app.get('/restaurants', async (req, reply) => {
    const tenantId = tenantIdFromRequest(req)
    const rows = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.tenantId, tenantId))
      .orderBy(restaurants.id)
    return ok(reply, rows)
  })

  app.post('/restaurants', async (req, reply) => {
    const tenantId = tenantIdFromRequest(req)
    const parsed = createRestaurantBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }

    const slug = normalizeRestaurantSlugInput(parsed.data.slug) ?? parsed.data.slug
    const [existing] = await db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.tenantId, tenantId), eq(restaurants.slug, slug)))
      .limit(1)
    if (existing) {
      return fail(reply, `Ya existe un restaurante con slug "${slug}" en este tenant`, 409, 'CONFLICT')
    }

    const [row] = await db
      .insert(restaurants)
      .values({ tenantId, name: parsed.data.name, slug, currency: parsed.data.currency, active: true })
      .returning()
    return ok(reply, row, 201)
  })

  app.put<{ Params: { id: string } }>('/restaurants/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)

    const tenantId = tenantIdFromRequest(req)
    const parsed = updateRestaurantBody.safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }

    const update: { name?: string; slug?: string; currency?: string } = {}
    if (parsed.data.name !== undefined) update.name = parsed.data.name
    if (parsed.data.slug !== undefined) {
      update.slug = normalizeRestaurantSlugInput(parsed.data.slug) ?? parsed.data.slug
    }
    if (parsed.data.currency !== undefined) update.currency = parsed.data.currency

    const [row] = await db
      .update(restaurants)
      .set(update)
      .where(and(eq(restaurants.id, id), eq(restaurants.tenantId, tenantId)))
      .returning()
    if (!row) return fail(reply, 'Restaurant not found', 404)
    return ok(reply, row)
  })

  app.patch<{ Params: { id: string } }>('/restaurants/:id/toggle', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)

    const tenantId = tenantIdFromRequest(req)
    const [current] = await db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), eq(restaurants.tenantId, tenantId)))
      .limit(1)
    if (!current) return fail(reply, 'Restaurant not found', 404)

    const [row] = await db
      .update(restaurants)
      .set({ active: !current.active })
      .where(and(eq(restaurants.id, id), eq(restaurants.tenantId, tenantId)))
      .returning()
    return ok(reply, row)
  })

  /** Devuelve los restaurantes activos del tenant, útil para el selector de login */
  app.get('/restaurants/public/:tenantSlug', async (req, reply) => {
    const { tenantSlug } = req.params as { tenantSlug: string }
    const slug = normalizeTenantSlugInput(tenantSlug)
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(
        and(sql`lower(${tenants.slug}) = ${slug}`, eq(tenants.active, true)),
      )
      .limit(1)
    if (!tenant) return fail(reply, 'Tenant not found', 404)

    const rows = await db
      .select({ name: restaurants.name, slug: restaurants.slug })
      .from(restaurants)
      .where(and(eq(restaurants.tenantId, tenant.id), eq(restaurants.active, true)))
      .orderBy(restaurants.id)
    return ok(reply, rows)
  })

  /* ─────────────────── TERMINALES POS ─────────────────── */

  app.get('/terminals', async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const rows = await db
      .select({
        id: posTerminals.id,
        name: posTerminals.name,
        appKey: posTerminals.appKey,
        active: posTerminals.active,
        createdAt: posTerminals.createdAt,
      })
      .from(posTerminals)
      .where(eq(posTerminals.restaurantId, restaurantId))
      .orderBy(posTerminals.id)
    return ok(reply, rows)
  })

  app.post('/terminals', async (req, reply) => {
    const restaurantId = restaurantIdFromRequest(req)
    const parsed = z.object({ name: z.string().min(1) }).safeParse(req.body)
    if (!parsed.success) {
      return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')
    }
    const { randomUUID } = await import('node:crypto')
    const [row] = await db
      .insert(posTerminals)
      .values({
        restaurantId,
        name: parsed.data.name,
        appKey: randomUUID(),
        active: true,
      })
      .returning()
    return ok(reply, row, 201)
  })

  app.patch<{ Params: { id: string } }>('/terminals/:id/toggle', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)

    const restaurantId = restaurantIdFromRequest(req)
    const [current] = await db
      .select()
      .from(posTerminals)
      .where(and(eq(posTerminals.id, id), eq(posTerminals.restaurantId, restaurantId)))
      .limit(1)
    if (!current) return fail(reply, 'Terminal not found', 404)

    const [row] = await db
      .update(posTerminals)
      .set({ active: !current.active })
      .where(and(eq(posTerminals.id, id), eq(posTerminals.restaurantId, restaurantId)))
      .returning()
    return ok(reply, row)
  })

  app.delete<{ Params: { id: string } }>('/terminals/:id', async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)

    const restaurantId = restaurantIdFromRequest(req)
    const [del] = await db
      .delete(posTerminals)
      .where(and(eq(posTerminals.id, id), eq(posTerminals.restaurantId, restaurantId)))
      .returning()
    if (!del) return fail(reply, 'Terminal not found', 404)
    return ok(reply, { deleted: true })
  })
}

export default adminRoutes
