import type { FastifyReply, FastifyRequest } from 'fastify'
import type { JwtUserPayload } from './tenant.js'
import { fail } from './reply.js'

// ---------------------------------------------------------------------------
// Jerarquía de roles — Bar POS
// ---------------------------------------------------------------------------

export type RoleConfig = { level: number; label: string }
export type RoleHierarchy = Record<string, RoleConfig>

export const barposRoles: RoleHierarchy = {
  super_admin: { level: 100, label: 'Super Admin' },
  owner:       { level: 80,  label: 'Dueño' },
  manager:     { level: 60,  label: 'Gerente' },
  admin:       { level: 60,  label: 'Admin' },  // alias local de manager
  bartender:   { level: 40,  label: 'Bartender' },
  cashier:     { level: 30,  label: 'Cajero' },
  waiter:      { level: 20,  label: 'Mesero' },
}

/**
 * Devuelve true si userRole tiene el nivel necesario para requiredRole.
 * Usa el nivel numérico — mayor nivel = más permisos.
 */
export function hasRole(
  userRole: string | undefined,
  requiredRole: string,
  hierarchy: RoleHierarchy = barposRoles,
): boolean {
  const userLevel = hierarchy[userRole ?? '']?.level ?? -1
  const requiredLevel = hierarchy[requiredRole]?.level ?? Infinity
  return userLevel >= requiredLevel
}

export function isValidRole(role: string, hierarchy: RoleHierarchy = barposRoles): boolean {
  return role in hierarchy
}

// ---------------------------------------------------------------------------

function normRole(role: string | undefined): string {
  return String(role ?? '')
    .trim()
    .toLowerCase()
}

/** JWT / users: mesero POS o variantes futuras en español. */
export function isWaiterRole(role: string | undefined): boolean {
  const r = normRole(role)
  return r === 'waiter' || r === 'mesero'
}

function isAdminOrSuper(role: string | undefined): boolean {
  return hasRole(role, 'manager')
}

/** Cajero POS (usuario/contraseña) — mismo nombre en DB: `cashier` (aceptamos `cajero` al guardar). */
export function isCashierRole(role: string | undefined): boolean {
  const r = normRole(role)
  return r === 'cashier' || r === 'cajero'
}

/** Abrir/cerrar turno y consultar turno actual: cualquier rol con nivel >= waiter. */
export function canOperateShifts(role: string | undefined): boolean {
  return hasRole(role, 'waiter')
}

export async function requireShiftStaff(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const user = req.user as JwtUserPayload | undefined
  if (!user?.role || !canOperateShifts(user.role)) {
    return fail(reply, 'No autorizado para operaciones de turno', 403)
  }
}

/** Solo admin y super pueden pasar. Los meseros (waiter) reciben 403. */
export async function requireAdmin(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const user = req.user as JwtUserPayload | undefined
  if (!user?.role || !isAdminOrSuper(user.role)) {
    return fail(reply, 'No autorizado', 403)
  }
}

/** Cuerpo JSON permitido a meseros en POST/PUT de mesas (mismo payload que el POS). */
const WAITER_TABLE_JSON_KEYS = new Set(['name', 'capacity'])

function assertWaiterTableJsonBody(
  req: FastifyRequest,
  reply: FastifyReply,
  requireName: boolean,
  errorMessage: string,
): void {
  const body = req.body
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return void fail(reply, 'No autorizado', 403)
  }
  const keys = Object.keys(body as Record<string, unknown>)
  if (requireName && !keys.includes('name')) {
    return void fail(reply, errorMessage, 403)
  }
  if (!keys.every((k) => WAITER_TABLE_JSON_KEYS.has(k))) {
    return void fail(reply, 'No autorizado', 403)
  }
}

function requireAdminOrWaiterWithTableJsonBody(
  req: FastifyRequest,
  reply: FastifyReply,
  requireName: boolean,
  waiterBodyError: string,
): void {
  const user = req.user as JwtUserPayload | undefined
  if (!user?.role) {
    return void fail(reply, 'No autorizado', 403)
  }
  if (isAdminOrSuper(user.role)) return
  if (!isWaiterRole(user.role)) {
    return void fail(reply, 'No autorizado', 403)
  }
  assertWaiterTableJsonBody(req, reply, requireName, waiterBodyError)
}

/**
 * POST /api/tables — admin/super: cuerpo según schema. Mesero: solo `name` y opcionalmente `capacity`.
 */
export async function requireAdminOrWaiterTableCreate(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  requireAdminOrWaiterWithTableJsonBody(
    req,
    reply,
    true,
    'Los meseros solo pueden crear mesas con nombre y capacidad',
  )
}

/**
 * PUT /api/tables/:id — admin/super: cuerpo completo (nombre, capacidad, etc.).
 * Mesero: solo claves `name` y opcionalmente `capacity` (en la ruta, `capacity` se ignora;
 * no puede enviar otros campos).
 */
export async function requireAdminOrWaiterTableNameUpdate(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  requireAdminOrWaiterWithTableJsonBody(
    req,
    reply,
    true,
    'Los meseros solo pueden cambiar el nombre de la mesa',
  )
}
