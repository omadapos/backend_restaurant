/**
 * Usuarios del panel (tabla `users`) — solo admin/super del mismo tenant.
 *
 * GET    /api/admin/users
 * POST   /api/admin/users
 * GET    /api/admin/users/:id
 * PUT    /api/admin/users/:id
 * PATCH  /api/admin/users/:id/toggle
 * POST   /api/admin/users/:id/password
 * DELETE /api/admin/users/:id
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { fail, ok } from '../../lib/reply.js'
import { requireAdmin } from '../../lib/roles.js'
import { tenantIdFromRequest, type JwtUserPayload } from '../../lib/tenant.js'
import { zodMessage } from '../../lib/zod-error.js'
import { authStubPreHandler } from '../../plugins/auth-stubs.js'
import * as svc from './users.service.js'

const createBody = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(6).max(128),
  role: z.enum(['admin', 'super', 'cashier']).optional(),
})

const updateBody = z.object({
  username: z.string().min(1).max(64).optional(),
  role: z.enum(['admin', 'super', 'cashier']).optional(),
})

const passwordBody = z.object({
  password: z.string().min(6).max(128),
})

const pinBody = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN debe ser exactamente 4 dígitos numéricos'),
})

const usersRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authStubPreHandler)

  const tenantCtx = (req: FastifyRequest) => {
    const u = req.user as JwtUserPayload
    return {
      tenantId: tenantIdFromRequest(req),
      actorId: u.id,
      actorRole: u.role,
    }
  }

  app.get('/', { preHandler: requireAdmin }, async (req, reply) => {
    const { tenantId } = tenantCtx(req)
    const rows = await svc.listUsers(tenantId)
    return ok(reply, rows)
  })

  app.post('/', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = createBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')

    const { tenantId, actorRole } = tenantCtx(req)
    const body = parsed.data
    if (body.role === 'super' && actorRole !== 'super') {
      return fail(reply, 'Solo un super puede crear usuarios super', 403)
    }

    const result = await svc.createUser(
      tenantId,
      {
        username: body.username.trim(),
        password: body.password,
        role: body.role ?? 'admin',
      },
      actorRole,
    )
    if ('error' in result) {
      if (result.error === 'username_taken') {
        return fail(reply, 'Ese nombre de usuario ya existe en este local', 409, 'CONFLICT')
      }
      if (result.error === 'forbidden') {
        return fail(reply, 'Solo un super puede crear usuarios super', 403)
      }
      if (result.error === 'invalid_role') {
        return fail(reply, 'Rol inválido', 400, 'VALIDATION_ERROR')
      }
      return fail(reply, 'Error al crear usuario', 400)
    }
    return ok(reply, result.user, 201)
  })

  app.get<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const { tenantId } = tenantCtx(req)
    const row = await svc.getUser(tenantId, id)
    if (!row) return fail(reply, 'Usuario no encontrado', 404)
    return ok(reply, row)
  })

  app.put<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = updateBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')

    const { tenantId, actorId, actorRole } = tenantCtx(req)
    const result = await svc.updateUser(tenantId, id, parsed.data, actorId, actorRole)
    if ('error' in result) {
      if (result.error === 'not_found') return fail(reply, 'Usuario no encontrado', 404)
      if (result.error === 'forbidden') return fail(reply, 'No autorizado', 403)
      if (result.error === 'username_taken') {
        return fail(reply, 'Ese nombre de usuario ya existe en este local', 409, 'CONFLICT')
      }
      if (result.error === 'invalid_role') return fail(reply, 'Rol inválido', 400, 'VALIDATION_ERROR')
      if (result.error === 'last_privileged') {
        return fail(
          reply,
          'Debe quedar al menos un administrador activo en el tenant',
          409,
          'CONFLICT',
        )
      }
      return fail(reply, 'Error al actualizar', 400)
    }
    return ok(reply, result.user)
  })

  app.patch<{ Params: { id: string } }>('/:id/toggle', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const { tenantId, actorId, actorRole } = tenantCtx(req)
    const result = await svc.toggleUser(tenantId, id, actorId, actorRole)
    if ('error' in result) {
      if (result.error === 'not_found') return fail(reply, 'Usuario no encontrado', 404)
      if (result.error === 'forbidden') return fail(reply, 'No autorizado', 403)
      if (result.error === 'last_privileged') {
        return fail(
          reply,
          'Debe quedar al menos un administrador activo en el tenant',
          409,
          'CONFLICT',
        )
      }
      return fail(reply, 'Error', 400)
    }
    return ok(reply, result.user)
  })

  app.post<{ Params: { id: string } }>('/:id/password', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = passwordBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')

    const { tenantId, actorRole } = tenantCtx(req)
    const result = await svc.setPassword(tenantId, id, parsed.data.password, actorRole)
    if ('error' in result) {
      if (result.error === 'not_found') return fail(reply, 'Usuario no encontrado', 404)
      if (result.error === 'forbidden') return fail(reply, 'No autorizado', 403)
      if (result.error === 'pin_in_use') return fail(reply, 'Este PIN ya está en uso', 409, 'CONFLICT')
      return fail(reply, 'Error', 400)
    }
    return ok(reply, { updated: true })
  })

  app.put<{ Params: { id: string } }>('/:id/pin', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const parsed = pinBody.safeParse(req.body)
    if (!parsed.success) return fail(reply, zodMessage(parsed.error), 400, 'VALIDATION_ERROR')

    const { tenantId, actorRole } = tenantCtx(req)
    const result = await svc.setPin(tenantId, id, parsed.data.pin, actorRole)
    if ('error' in result) {
      if (result.error === 'not_found') return fail(reply, 'Usuario no encontrado', 404)
      if (result.error === 'forbidden') return fail(reply, 'No autorizado', 403)
      if (result.error === 'pin_in_use') return fail(reply, 'Este PIN ya está en uso', 409, 'CONFLICT')
      return fail(reply, 'Error', 400)
    }
    return ok(reply, { pinSet: true })
  })

  app.delete<{ Params: { id: string } }>('/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) return fail(reply, 'Invalid id', 400)
    const { tenantId, actorId, actorRole } = tenantCtx(req)
    const result = await svc.deleteUser(tenantId, id, actorId, actorRole)
    if ('error' in result) {
      if (result.error === 'not_found') return fail(reply, 'Usuario no encontrado', 404)
      if (result.error === 'self_delete') return fail(reply, 'No puedes eliminar tu propio usuario', 403)
      if (result.error === 'forbidden') return fail(reply, 'No autorizado', 403)
      if (result.error === 'last_privileged') {
        return fail(
          reply,
          'Debe quedar al menos un administrador activo en el tenant',
          409,
          'CONFLICT',
        )
      }
      return fail(reply, 'Error', 400)
    }
    return ok(reply, { deleted: true })
  })
}

export default usersRoutes
