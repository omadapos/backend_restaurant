import { and, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { orders, tables } from '../../db/schema.js'

export async function listActiveTables(restaurantId: number) {
  return db
    .select()
    .from(tables)
    .where(and(eq(tables.restaurantId, restaurantId), eq(tables.active, true)))
    .orderBy(tables.id)
}

export async function createTable(
  restaurantId: number,
  data: { name: string; capacity?: number },
) {
  const [row] = await db
    .insert(tables)
    .values({
      restaurantId,
      name: data.name,
      capacity: data.capacity ?? 4,
      active: true,
    })
    .returning()
  return row
}

export async function updateTable(
  restaurantId: number,
  id: number,
  data: { name?: string; capacity?: number },
) {
  const [row] = await db
    .update(tables)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
    })
    .where(and(eq(tables.id, id), eq(tables.restaurantId, restaurantId)))
    .returning()
  return row ?? null
}

export async function toggleTableActive(restaurantId: number, id: number) {
  const [current] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, id), eq(tables.restaurantId, restaurantId)))
  if (!current) return null
  const [row] = await db
    .update(tables)
    .set({ active: !current.active })
    .where(and(eq(tables.id, id), eq(tables.restaurantId, restaurantId)))
    .returning()
  return row
}

export async function deleteTableIfAllowed(restaurantId: number, id: number) {
  const open = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.restaurantId, restaurantId),
        eq(orders.tableId, id),
        eq(orders.status, 'open'),
      ),
    )
    .limit(1)
  if (open.length > 0) {
    return { ok: false as const, reason: 'open_orders' }
  }
  const [del] = await db
    .delete(tables)
    .where(and(eq(tables.id, id), eq(tables.restaurantId, restaurantId)))
    .returning()
  if (!del) return { ok: false as const, reason: 'not_found' }
  return { ok: true as const }
}

export async function getTableById(restaurantId: number, id: number) {
  const [row] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, id), eq(tables.restaurantId, restaurantId)))
  return row ?? null
}

export type TableStatus = 'available' | 'occupied' | 'waiting-for-bill' | 'dirty'

export async function updateTableStatus(
  restaurantId: number,
  id: number,
  status: TableStatus,
) {
  const [row] = await db
    .update(tables)
    .set({ status })
    .where(and(eq(tables.id, id), eq(tables.restaurantId, restaurantId)))
    .returning()
  return row ?? null
}
