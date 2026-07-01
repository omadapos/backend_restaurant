/**
 * Auth del API
 * - POST /login          — admin dashboard (usuario + contraseña, tabla `users`)
 * - POST /login-pin      — meseros POS (PIN, tabla `waiters`)
 * - POST /refresh        — refresh token rotativo → nuevo access + refresh token
 * - POST /logout         — revoca sesión en DB + blacklist del access token
 * - POST /switch-restaurant — cambia restaurante activo sin re-autenticar
 * - GET  /me             — datos del usuario autenticado
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { blacklistToken } from '../../lib/token-blacklist.js'
import {
  DEFAULT_TENANT_SLUG,
  restaurantIdFromRequest,
  tenantIdFromRequest,
  type JwtUserPayload,
} from '../../lib/tenant.js'
import { authService } from './auth.service.js'

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  tenantSlug: z.string().min(1).optional(),
  restaurantSlug: z.string().min(1).optional(),
})

const waiterPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN debe ser exactamente 4 dígitos'),
  appKey: z.string().uuid('appKey debe ser un UUID').optional(),
  tenantSlug: z.string().min(1).optional(),
  restaurantSlug: z.string().min(1).optional(),
})

const refreshSchema = z.object({
  refreshToken: z.string().min(20),
})

const authRoutes: FastifyPluginAsync = async (app) => {
  // -------------------------------------------------------------------------
  // POST /login — usuario + contraseña
  // -------------------------------------------------------------------------
  app.post('/login', {
    config: {
      rateLimit: {
        max: 10,
        timeWindow: '1 minute',
        errorResponseBuilder: () => ({
          success: false,
          error: 'Demasiados intentos. Espera 1 minuto.',
        }),
      },
    },
  }, async (req, reply) => {
    const body = loginSchema.safeParse(req.body)
    if (!body.success) {
      return fail(reply, 'Usuario y contraseña requeridos', 400, 'VALIDATION_ERROR')
    }

    const result = await authService.login(
      body.data.username,
      body.data.password,
      body.data.tenantSlug,
      body.data.restaurantSlug,
      req.ip,
      req.headers['user-agent'],
    )
    if (!result) {
      return fail(reply, 'Usuario, contraseña o restaurante incorrectos', 401)
    }

    return ok(reply, result)
  })

  // -------------------------------------------------------------------------
  // POST /login-pin / POST /login-waiter-pin — meseros por PIN
  // -------------------------------------------------------------------------
  const loginWaiterPinHandler = async (req: FastifyRequest, reply: FastifyReply) => {
    const body = waiterPinSchema.safeParse(req.body)
    if (!body.success) {
      const msg =
        body.error.flatten().fieldErrors.pin?.[0] ??
        body.error.errors[0]?.message ??
        'PIN inválido'
      return fail(reply, msg, 400, 'VALIDATION_ERROR')
    }

    const clientKey = body.data.appKey?.trim()
      ? `appKey:${body.data.appKey.trim()}`
      : `ip:${req.ip}`

    const result = await authService.loginWaiterPin(
      body.data.pin,
      body.data.tenantSlug,
      body.data.restaurantSlug,
      body.data.appKey,
      clientKey,
      req.ip,
      req.headers['user-agent'],
    )

    if (!result) return fail(reply, 'PIN incorrecto', 401)
    if ('error' in result && result.error === 'locked') {
      return fail(
        reply,
        `Demasiados intentos fallidos. Espera ${result.waitSeconds} segundos.`,
        429,
        'TOO_MANY_REQUESTS',
      )
    }

    return ok(reply, result)
  }

  const pinRateLimit = {
    config: {
      rateLimit: {
        max: 10,
        timeWindow: '1 minute',
        errorResponseBuilder: () => ({
          success: false,
          error: 'Demasiados intentos. Espera 1 minuto.',
        }),
      },
    },
  }
  app.post('/login-waiter-pin', pinRateLimit, loginWaiterPinHandler)
  app.post('/login-pin', pinRateLimit, loginWaiterPinHandler)

  // -------------------------------------------------------------------------
  // POST /refresh — rota el refresh token y emite nuevo access token
  // -------------------------------------------------------------------------
  app.post('/refresh', async (req, reply) => {
    const body = refreshSchema.safeParse(req.body)
    if (!body.success) {
      return fail(reply, 'refreshToken requerido', 400, 'VALIDATION_ERROR')
    }

    const result = await authService.refresh(body.data.refreshToken)
    if (!result) return fail(reply, 'Sesión inválida o expirada', 401)

    return ok(reply, result)
  })

  // -------------------------------------------------------------------------
  // POST /switch-restaurant — cambia restaurante sin re-autenticar
  // -------------------------------------------------------------------------
  app.post('/switch-restaurant', async (req, reply) => {
    const body = z.object({ restaurantSlug: z.string().min(1) }).safeParse(req.body)
    if (!body.success) {
      return fail(reply, 'restaurantSlug requerido', 400, 'VALIDATION_ERROR')
    }
    const u = req.user as JwtUserPayload
    if (!u?.id || !u?.tenantId) {
      return fail(reply, 'Token inválido', 401)
    }
    const result = await authService.switchRestaurant(
      u.id,
      u.tenantId,
      u.role ?? 'admin',
      u.username,
      body.data.restaurantSlug,
      req.ip,
      req.headers['user-agent'],
    )
    if (!result) {
      return fail(reply, 'Restaurante no encontrado en este tenant', 404)
    }
    return ok(reply, result)
  })

  // -------------------------------------------------------------------------
  // POST /logout — revoca sesión en DB + blacklist del access token en memoria
  // -------------------------------------------------------------------------
  app.post('/logout', async (req, reply) => {
    const u = req.user as JwtUserPayload | undefined
    // Revocar sesión por mid (session ID en claims canónicos)
    await authService.revokeSession(u?.mid)
    // Blacklist del access token por el tiempo restante
    if (u?.jti && u?.exp) {
      blacklistToken(u.jti, u.exp)
    }
    return ok(reply, { loggedOut: true })
  })

  // -------------------------------------------------------------------------
  // GET /me — datos del usuario autenticado
  // -------------------------------------------------------------------------
  app.get('/me', async (req, reply) => {
    const u = req.user as Record<string, unknown>
    const tenantId = tenantIdFromRequest(req)
    const restaurantId = restaurantIdFromRequest(req)
    return ok(reply, {
      ...u,
      tenantId: u.tenantId ?? tenantId,
      tenantSlug: u.tenantSlug ?? DEFAULT_TENANT_SLUG,
      restaurantId: u.restaurantId ?? restaurantId,
      restaurantSlug: u.restaurantSlug ?? null,
    })
  })
}

export default authRoutes
