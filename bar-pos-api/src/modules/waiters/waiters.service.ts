import { and, asc, count, eq, isNotNull, ne } from 'drizzle-orm'
import bcrypt from 'bcryptjs'
import { db } from '../../db/index.js'
import { restaurants, users, waiters } from '../../db/schema.js'

async function isPinUsedInRestaurant(pin: string, restaurantId: number, excludeWaiterId?: number): Promise<boolean> {
  // Check other active waiters in same restaurant
  const otherWaiters = await db
    .select({ pinHash: waiters.pinHash })
    .from(waiters)
    .where(and(
      eq(waiters.restaurantId, restaurantId),
      eq(waiters.active, true),
      ...(excludeWaiterId != null ? [ne(waiters.id, excludeWaiterId)] : []),
    ))
  for (const w of otherWaiters) {
    if (w.pinHash && await bcrypt.compare(pin, w.pinHash)) return true
  }

  // Check active users with pinHash in this restaurant's tenant
  const [rest] = await db
    .select({ tenantId: restaurants.tenantId })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1)
  if (rest) {
    const usersWithPin = await db
      .select({ pinHash: users.pinHash })
      .from(users)
      .where(and(eq(users.tenantId, rest.tenantId), eq(users.active, true), isNotNull(users.pinHash)))
    for (const u of usersWithPin) {
      if (u.pinHash && await bcrypt.compare(pin, u.pinHash)) return true
    }
  }
  return false
}

export async function listWaiters(
  restaurantId: number,
  opts: { limit?: number; offset?: number } = {},
) {
  const { limit, offset = 0 } = opts
  const where = eq(waiters.restaurantId, restaurantId)
  const [{ total }] = await db.select({ total: count() }).from(waiters).where(where)
  const cols = { id: waiters.id, name: waiters.name, code: waiters.code, active: waiters.active, createdAt: waiters.createdAt }
  const q = db.select(cols).from(waiters).where(where).orderBy(asc(waiters.code), asc(waiters.id))
  if (limit !== undefined) q.limit(limit).offset(offset)
  const items = await q
  return { items, total: Number(total) }
}

export async function getWaiterById(restaurantId: number, id: number) {
  const [row] = await db
    .select({
      id: waiters.id,
      name: waiters.name,
      code: waiters.code,
      active: waiters.active,
      createdAt: waiters.createdAt,
    })
    .from(waiters)
    .where(and(eq(waiters.id, id), eq(waiters.restaurantId, restaurantId)))
  return row ?? null
}

export async function createWaiter(
  restaurantId: number,
  data: { name: string; code: string; pin: string },
) {
  const [existing] = await db
    .select({ id: waiters.id })
    .from(waiters)
    .where(and(eq(waiters.restaurantId, restaurantId), eq(waiters.code, data.code)))
    .limit(1)
  if (existing) return { error: 'code_taken' as const }

  if (await isPinUsedInRestaurant(data.pin, restaurantId)) {
    return { error: 'pin_in_use' as const }
  }

  const pinHash = await bcrypt.hash(data.pin, 10)
  const [row] = await db
    .insert(waiters)
    .values({ restaurantId, name: data.name, code: data.code, pinHash, active: true })
    .returning({ id: waiters.id, name: waiters.name, code: waiters.code, active: waiters.active, createdAt: waiters.createdAt })
  return { waiter: row }
}

export async function updateWaiter(
  restaurantId: number,
  id: number,
  data: { name?: string; code?: string },
) {
  if (data.code !== undefined) {
    const [existing] = await db
      .select({ id: waiters.id })
      .from(waiters)
      .where(and(eq(waiters.restaurantId, restaurantId), eq(waiters.code, data.code)))
      .limit(1)
    if (existing && existing.id !== id) return { error: 'code_taken' as const }
  }

  const [row] = await db
    .update(waiters)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.code !== undefined ? { code: data.code } : {}),
    })
    .where(and(eq(waiters.id, id), eq(waiters.restaurantId, restaurantId)))
    .returning({ id: waiters.id, name: waiters.name, code: waiters.code, active: waiters.active, createdAt: waiters.createdAt })
  return row ? { waiter: row } : { error: 'not_found' as const }
}

export async function toggleWaiter(restaurantId: number, id: number) {
  const [current] = await db
    .select()
    .from(waiters)
    .where(and(eq(waiters.id, id), eq(waiters.restaurantId, restaurantId)))
  if (!current) return null

  const [row] = await db
    .update(waiters)
    .set({ active: !current.active })
    .where(and(eq(waiters.id, id), eq(waiters.restaurantId, restaurantId)))
    .returning({ id: waiters.id, name: waiters.name, code: waiters.code, active: waiters.active, createdAt: waiters.createdAt })
  return row ?? null
}

export async function resetPin(restaurantId: number, id: number, pin: string) {
  const [exists] = await db
    .select({ id: waiters.id })
    .from(waiters)
    .where(and(eq(waiters.id, id), eq(waiters.restaurantId, restaurantId)))
    .limit(1)
  if (!exists) return { error: 'not_found' as const }

  if (await isPinUsedInRestaurant(pin, restaurantId, id)) {
    return { error: 'pin_in_use' as const }
  }

  const pinHash = await bcrypt.hash(pin, 10)
  await db
    .update(waiters)
    .set({ pinHash })
    .where(and(eq(waiters.id, id), eq(waiters.restaurantId, restaurantId)))
  return { ok: true as const }
}
