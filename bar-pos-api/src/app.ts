import 'dotenv/config'
import { createRequire } from 'node:module'
import Fastify from 'fastify'
import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import { isBlacklisted } from './lib/token-blacklist.js'
import { runStartupSeeds } from './db/seed.js'
import { currencyFromRequest, restaurantIdFromRequest } from './lib/tenant.js'
import corsPlugin from './plugins/cors.js'

const _require = createRequire(import.meta.url)
const APP_VERSION = (_require('../package.json') as { version: string }).version
import helmetPlugin from './plugins/helmet.js'
import authRoutes from './modules/auth/auth.routes.js'
import { setFastifyAuth } from './modules/auth/auth.service.js'
import categoriesRoutes from './modules/categories/categories.routes.js'
import measuresRoutes from './modules/measures/measures.routes.js'
import ordersRoutes from './modules/orders/orders.routes.js'
import productsRoutes from './modules/products/products.routes.js'
import reportsRoutes from './modules/reports/reports.routes.js'
import adminRoutes from './modules/admin/admin.routes.js'
import tablesRoutes from './modules/tables/tables.routes.js'
import waitersRoutes from './modules/waiters/waiters.routes.js'
import usersRoutes from './modules/users/users.routes.js'
import approvalRequestsRoutes from './modules/approval-requests/approval-requests.routes.js'
import approvalPublicRoutes from './modules/approval-requests/approval-public.routes.js'
import telegramRoutes from './modules/telegram/telegram.routes.js'
import shiftsRoutes from './modules/shifts/shifts.routes.js'
import settingsRoutes from './modules/settings/settings.routes.js'
import downloadsRoutes from './modules/downloads/downloads.routes.js'

// Validación temprana de variables de entorno críticas
const missingEnv: string[] = []
if (!process.env.JWT_SECRET) missingEnv.push('JWT_SECRET')
if (!process.env.DATABASE_URL) missingEnv.push('DATABASE_URL')
if (missingEnv.length > 0) {
  console.error(`FATAL: variables de entorno requeridas no configuradas: ${missingEnv.join(', ')}`)
  process.exit(1)
}
if ((process.env.JWT_SECRET ?? '').length < 32) {
  console.error('FATAL: JWT_SECRET debe tener al menos 32 caracteres')
  process.exit(1)
}
const _taxRate = Number(process.env.TAX_RATE ?? 0)
if (isNaN(_taxRate) || _taxRate < 0 || _taxRate > 100) {
  console.error('FATAL: TAX_RATE debe ser un número entre 0 y 100')
  process.exit(1)
}

const app = Fastify({ logger: true })

await app.register(corsPlugin)
await app.register(helmetPlugin)
await app.register(rateLimit, { global: false })

await app.register(jwt, { secret: process.env.JWT_SECRET as string })

setFastifyAuth(app)

app.addHook('onResponse', async (request, reply) => {
  const method = request.method
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return
  const path = (request.raw.url ?? '').split('?')[0]
  if (!path.startsWith('/api/')) return
  const u = request.user as Record<string, unknown> | undefined
  request.log.info({
    audit: true,
    method,
    path,
    status: reply.statusCode,
    userId: u?.id ?? null,
    username: u?.username ?? null,
    role: u?.role ?? null,
    tenantId: u?.tenantId ?? null,
    restaurantId: u?.restaurantId ?? null,
  }, 'mutation')
})

app.addHook('onRequest', async (request, reply) => {
  const raw = request.raw.url ?? ''
  const path = raw.split('?')[0] ?? ''
  if (request.method === 'OPTIONS') return
  if (!path.startsWith('/api/')) return
  if (request.method === 'POST') {
    if (path === '/api/auth/login') return
    if (path === '/api/auth/login-waiter-pin') return
    if (path === '/api/auth/login-pin') return
    if (path === '/api/auth/refresh') return
    if (path === '/api/telegram/webhook') return
  }
  if (request.method === 'GET' && path === '/api/version') return
  if (request.method === 'GET' && path.startsWith('/api/admin/restaurants/public/')) return
  if (request.method === 'GET' && path.startsWith('/api/downloads/')) return
  try {
    await request.jwtVerify()
  } catch {
    return reply.status(401).send({ success: false, error: 'Token inválido o expirado' })
  }
  const u = request.user as { jti?: string } | undefined
  if (u?.jti && isBlacklisted(u.jti)) {
    return reply.status(401).send({ success: false, error: 'Sesión cerrada. Inicia sesión de nuevo.' })
  }
})

await app.register(authRoutes, { prefix: '/api/auth' })

await app.register(tablesRoutes, { prefix: '/api/tables' })
await app.register(categoriesRoutes, { prefix: '/api/categories' })
await app.register(productsRoutes, { prefix: '/api/products' })
await app.register(measuresRoutes, { prefix: '/api/measures' })
await app.register(ordersRoutes, { prefix: '/api/orders' })
await app.register(reportsRoutes, { prefix: '/api/reports' })
await app.register(adminRoutes, { prefix: '/api/admin' })
await app.register(usersRoutes, { prefix: '/api/admin/users' })
await app.register(waitersRoutes, { prefix: '/api/waiters' })
await app.register(approvalRequestsRoutes, { prefix: '/api/approval-requests' })
await app.register(approvalPublicRoutes)
await app.register(telegramRoutes, { prefix: '/api/telegram' })
await app.register(shiftsRoutes, { prefix: '/api/shifts' })
await app.register(settingsRoutes, { prefix: '/api/settings' })
await app.register(downloadsRoutes, { prefix: '/api/downloads' })

app.get('/api/version', async () => ({
  version: APP_VERSION,
  appName: 'BarPOS',
  environment: process.env.NODE_ENV ?? 'development',
}))

app.get('/api/config', async (req) => {
  const currencyCode = currencyFromRequest(req)
  try {
    const { db } = await import('./db/index.js')
    const { restaurants } = await import('./db/schema.js')
    const { eq } = await import('drizzle-orm')
    const restaurantId = restaurantIdFromRequest(req)
    const [row] = await db
      .select({ currencyLocale: restaurants.currencyLocale })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1)
    return { version: APP_VERSION, currencyCode, currencyLocale: row?.currencyLocale ?? 'es-CO' }
  } catch {
    return { version: APP_VERSION, currencyCode, currencyLocale: 'es-CO' }
  }
})

app.get('/', async () => ({
  service: 'bar-pos-api',
  message:
    'API REST del POS (multi-tenant, multi-restaurante). Login: body.tenantSlug + body.restaurantSlug (opcional, default = primer restaurante activo).',
  health: '/health',
  api: '/api',
  routes: [
    '/api/auth/login',
    '/api/auth/login-waiter-pin',
    '/api/auth/login-pin',
    '/api/auth/me',
    '/api/tables',
    '/api/categories',
    '/api/products',
    '/api/measures',
    '/api/orders',
    '/api/reports',
    '/api/admin/tenants',
    '/api/admin/restaurants',
    '/api/admin/restaurants/public/:tenantSlug',
    '/api/admin/users',
    '/api/approval-requests',
    '/a/:token (public — aprobar)',
    '/r/:token (public — rechazar)',
  ],
}))

app.get('/health', async (_req, reply) => {
  try {
    const { pool } = await import('./db/index.js')
    await pool.query('SELECT 1')
    return reply.send({ ok: true, ts: new Date().toISOString(), db: 'connected' })
  } catch {
    return reply.status(503).send({ ok: false, ts: new Date().toISOString(), db: 'disconnected' })
  }
})

const start = async () => {
  await runStartupSeeds()
  const port = Number(process.env.PORT) || 3001
  const host = process.env.HOST || '0.0.0.0'
  await app.listen({ port, host })
  app.log.info(`Listening on http://${host}:${port}`)
}

start().catch((err) => {
  app.log.error(err)
  process.exit(1)
})

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received — shutting down gracefully`)
  await app.close()
  process.exit(0)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
