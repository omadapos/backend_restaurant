import { and, asc, count, eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import {
  bottleMeasures,
  categories,
  orderItems,
  orders,
  products,
} from '../../db/schema.js'

export async function listProducts(
  restaurantId: number,
  opts: { categoryId?: number; limit?: number; offset?: number } = {},
) {
  const { categoryId, limit, offset = 0 } = opts

  if (categoryId !== undefined) {
    const [cat] = await db
      .select()
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.restaurantId, restaurantId)))
    if (!cat) return { items: [], total: 0 }

    const where = and(eq(products.restaurantId, restaurantId), eq(products.categoryId, categoryId), eq(products.active, true))
    const [{ total }] = await db.select({ total: count() }).from(products).where(where)
    const q = db.select().from(products).where(where).orderBy(asc(products.id))
    if (limit !== undefined) q.limit(limit).offset(offset)
    const prods = await q

    if (cat.isBottleCategory) {
      const productIds = prods.map((p) => p.id)
      const allMeasures = productIds.length
        ? await db
            .select()
            .from(bottleMeasures)
            .where(and(eq(bottleMeasures.restaurantId, restaurantId), inArray(bottleMeasures.productId, productIds)))
            .orderBy(asc(bottleMeasures.sortOrder), asc(bottleMeasures.id))
        : []
      const measuresMap = new Map<number, typeof allMeasures>()
      for (const m of allMeasures) {
        if (m.productId == null) continue
        const list = measuresMap.get(m.productId) ?? []
        list.push(m)
        measuresMap.set(m.productId, list)
      }
      return { items: prods.map((p) => ({ ...p, measures: measuresMap.get(p.id) ?? [] })), total: Number(total) }
    }
    return { items: prods, total: Number(total) }
  }

  const where = and(eq(products.restaurantId, restaurantId), eq(products.active, true))
  const [{ total }] = await db.select({ total: count() }).from(products).where(where)
  const q = db.select().from(products).where(where).orderBy(asc(products.id))
  if (limit !== undefined) q.limit(limit).offset(offset)
  const items = await q
  return { items, total: Number(total) }
}

export async function importProducts(
  restaurantId: number,
  rows: { name: string; categoryId?: number | null; price?: number }[],
) {
  let created = 0
  const errors: { index: number; name: string; error: string }[] = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row.name?.trim()) { errors.push({ index: i, name: row.name ?? '', error: 'nombre requerido' }); continue }
    if (row.categoryId != null) {
      const [cat] = await db.select({ id: categories.id }).from(categories)
        .where(and(eq(categories.id, row.categoryId), eq(categories.restaurantId, restaurantId))).limit(1)
      if (!cat) { errors.push({ index: i, name: row.name, error: `categoría ${row.categoryId} no encontrada` }); continue }
    }
    await db.insert(products).values({ restaurantId, name: row.name.trim(), categoryId: row.categoryId ?? null, price: row.price ?? 0, active: true })
    created++
  }
  return { created, errors }
}

export async function getProductById(restaurantId: number, id: number) {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.restaurantId, restaurantId)))
  return row ?? null
}

export async function listMeasuresForProduct(restaurantId: number, productId: number) {
  return db
    .select()
    .from(bottleMeasures)
    .where(
      and(
        eq(bottleMeasures.restaurantId, restaurantId),
        eq(bottleMeasures.productId, productId),
      ),
    )
    .orderBy(asc(bottleMeasures.sortOrder), asc(bottleMeasures.id))
}

export async function createProduct(
  restaurantId: number,
  data: {
    categoryId?: number | null
    name: string
    price?: number
    imageUrl?: string | null
  },
) {
  if (data.categoryId != null) {
    const [cat] = await db
      .select()
      .from(categories)
      .where(
        and(
          eq(categories.id, data.categoryId),
          eq(categories.restaurantId, restaurantId),
        ),
      )
    if (!cat) return null
  }
  const [row] = await db
    .insert(products)
    .values({
      restaurantId,
      categoryId: data.categoryId ?? null,
      name: data.name,
      price: data.price ?? 0,
      active: true,
      imageUrl: data.imageUrl ?? null,
    })
    .returning()
  return row
}

export async function updateProduct(
  restaurantId: number,
  id: number,
  data: {
    categoryId?: number | null
    name?: string
    price?: number
    imageUrl?: string | null
  },
) {
  if (data.categoryId !== undefined && data.categoryId != null) {
    const [cat] = await db
      .select()
      .from(categories)
      .where(
        and(
          eq(categories.id, data.categoryId),
          eq(categories.restaurantId, restaurantId),
        ),
      )
    if (!cat) return null
  }
  const [row] = await db
    .update(products)
    .set({
      ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.price !== undefined ? { price: data.price } : {}),
      ...('imageUrl' in data ? { imageUrl: data.imageUrl ?? null } : {}),
    })
    .where(and(eq(products.id, id), eq(products.restaurantId, restaurantId)))
    .returning()
  return row ?? null
}

export async function deleteProduct(restaurantId: number, id: number) {
  const [p] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, id), eq(products.restaurantId, restaurantId)))
    .limit(1)
  if (!p) return { ok: false as const, reason: 'not_found' }

  const [inOpenOrder] = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(eq(orderItems.productId, id), eq(orders.status, 'open')))
    .limit(1)
  if (inOpenOrder) return { ok: false as const, reason: 'open_orders' }

  await db.delete(products).where(and(eq(products.id, id), eq(products.restaurantId, restaurantId)))
  return { ok: true as const }
}

export async function toggleProductActive(restaurantId: number, id: number) {
  const [current] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.restaurantId, restaurantId)))
  if (!current) return null
  const [row] = await db
    .update(products)
    .set({ active: !current.active })
    .where(and(eq(products.id, id), eq(products.restaurantId, restaurantId)))
    .returning()
  return row
}
