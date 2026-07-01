import bcrypt from 'bcryptjs'
import { and, asc, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { restaurants, users, waiters } from '../../db/schema.js'

const PRIVILEGED_ROLES = ['admin', 'super'] as const

function normalizeRoleForCreate(
  raw: string,
  actorRole: string | undefined,
): { role: string } | { error: 'invalid_role' | 'forbidden' } {
  const r = String(raw).trim().toLowerCase()
  const actor = String(actorRole ?? '').trim().toLowerCase()
  if (r === 'super') {
    if (actor !== 'super') return { error: 'forbidden' }
    return { role: 'super' }
  }
  if (r === 'admin') return { role: 'admin' }
  if (r === 'cashier' || r === 'cajero') return { role: 'cashier' }
  return { error: 'invalid_role' }
}

export type DashboardUserRow = {
  id: number
  username: string
  role: string | null
  active: boolean | null
  createdAt: Date | null
}

function isPrivilegedRole(role: string | null | undefined) {
  return role != null && PRIVILEGED_ROLES.includes(role as (typeof PRIVILEGED_ROLES)[number])
}

export async function listUsers(tenantId: number): Promise<DashboardUserRow[]> {
  return db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.tenantId, tenantId))
    .orderBy(asc(users.username))
}

export async function getUser(
  tenantId: number,
  id: number,
): Promise<DashboardUserRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .limit(1)
  return row ?? null
}

async function countActivePrivileged(tenantId: number): Promise<number> {
  const rows = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(
      and(eq(users.tenantId, tenantId), eq(users.active, true)),
    )
  return rows.filter((r) => isPrivilegedRole(r.role)).length
}

export async function createUser(
  tenantId: number,
  data: { username: string; password: string; role: string },
  actorRole: string | undefined,
) {
  const roleRes = normalizeRoleForCreate(data.role ?? 'admin', actorRole)
  if ('error' in roleRes) return roleRes
  const role = roleRes.role

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.username, data.username)))
    .limit(1)
  if (existing) return { error: 'username_taken' as const }

  const passwordHash = await bcrypt.hash(data.password, 10)
  const [row] = await db
    .insert(users)
    .values({
      tenantId,
      username: data.username,
      passwordHash,
      role,
      active: true,
    })
    .returning({
      id: users.id,
      username: users.username,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
    })
  return { user: row! }
}

export async function updateUser(
  tenantId: number,
  id: number,
  data: { username?: string; role?: string },
  actorId: number,
  actorRole: string | undefined,
) {
  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .limit(1)
  if (!target) return { error: 'not_found' as const }

  if (target.role === 'super' && actorRole !== 'super') {
    return { error: 'forbidden' as const }
  }

  const update: { username?: string; role?: string } = {}
  if (data.username !== undefined) update.username = data.username
  if (data.role !== undefined) {
    const nextRole = data.role === 'cajero' ? 'cashier' : data.role
    if (nextRole === 'super' && actorRole !== 'super') {
      return { error: 'forbidden' as const }
    }
    if (nextRole !== 'admin' && nextRole !== 'super' && nextRole !== 'cashier') {
      return { error: 'invalid_role' as const }
    }
    update.role = nextRole
  }

  if (update.username !== undefined) {
    const [clash] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.tenantId, tenantId),
          eq(users.username, update.username),
          ne(users.id, id),
        ),
      )
      .limit(1)
    if (clash) return { error: 'username_taken' as const }
  }

  if (update.role !== undefined && id === actorId) {
    const wasPriv = isPrivilegedRole(target.role)
    const willPriv = isPrivilegedRole(update.role)
    if (wasPriv && !willPriv) {
      const n = await countActivePrivileged(tenantId)
      if (n <= 1) return { error: 'last_privileged' as const }
    }
  }

  const [row] = await db
    .update(users)
    .set(update)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .returning({
      id: users.id,
      username: users.username,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
    })
  return { user: row! }
}

export async function toggleUser(
  tenantId: number,
  id: number,
  actorId: number,
  actorRole: string | undefined,
) {
  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .limit(1)
  if (!target) return { error: 'not_found' as const }

  if (target.role === 'super' && actorRole !== 'super') {
    return { error: 'forbidden' as const }
  }

  const nextActive = !target.active
  if (target.active && !nextActive && isPrivilegedRole(target.role)) {
    const n = await countActivePrivileged(tenantId)
    if (n <= 1) return { error: 'last_privileged' as const }
  }

  const [row] = await db
    .update(users)
    .set({ active: nextActive })
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .returning({
      id: users.id,
      username: users.username,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
    })
  return { user: row! }
}

export async function setPassword(
  tenantId: number,
  id: number,
  password: string,
  actorRole: string | undefined,
) {
  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .limit(1)
  if (!target) return { error: 'not_found' as const }

  if (target.role === 'super' && actorRole !== 'super') {
    return { error: 'forbidden' as const }
  }

  const passwordHash = await bcrypt.hash(password, 10)
  await db
    .update(users)
    .set({ passwordHash })
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
  return { ok: true as const }
}

async function isPinUsedInTenant(pin: string, tenantId: number, excludeUserId: number): Promise<boolean> {
  // Check other active users in the same tenant
  const otherUsers = await db
    .select({ pinHash: users.pinHash })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.active, true), isNotNull(users.pinHash), ne(users.id, excludeUserId)))
  for (const u of otherUsers) {
    if (u.pinHash && await bcrypt.compare(pin, u.pinHash)) return true
  }

  // Check active waiters in any restaurant of this tenant
  const tenantRestaurants = await db
    .select({ id: restaurants.id })
    .from(restaurants)
    .where(eq(restaurants.tenantId, tenantId))
  if (tenantRestaurants.length > 0) {
    const rIds = tenantRestaurants.map(r => r.id)
    const activeWaiters = await db
      .select({ pinHash: waiters.pinHash })
      .from(waiters)
      .where(and(inArray(waiters.restaurantId, rIds), eq(waiters.active, true)))
    for (const w of activeWaiters) {
      if (w.pinHash && await bcrypt.compare(pin, w.pinHash)) return true
    }
  }
  return false
}

export async function setPin(
  tenantId: number,
  id: number,
  pin: string,
  actorRole: string | undefined,
) {
  const [target] = await db
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .limit(1)
  if (!target) return { error: 'not_found' as const }

  if (target.role === 'super' && actorRole !== 'super') {
    return { error: 'forbidden' as const }
  }

  if (await isPinUsedInTenant(pin, tenantId, id)) {
    return { error: 'pin_in_use' as const }
  }

  const pinHash = await bcrypt.hash(pin, 10)
  await db
    .update(users)
    .set({ pinHash })
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
  return { ok: true as const }
}

export async function deleteUser(
  tenantId: number,
  id: number,
  actorId: number,
  actorRole: string | undefined,
) {
  if (id === actorId) return { error: 'self_delete' as const }

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
    .limit(1)
  if (!target) return { error: 'not_found' as const }

  if (target.role === 'super' && actorRole !== 'super') {
    return { error: 'forbidden' as const }
  }

  if (isPrivilegedRole(target.role) && target.active) {
    const n = await countActivePrivileged(tenantId)
    if (n <= 1) return { error: 'last_privileged' as const }
  }

  await db
    .delete(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.id, id)))
  return { ok: true as const }
}
