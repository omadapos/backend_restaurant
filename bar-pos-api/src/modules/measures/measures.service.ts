import { and, asc, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { bottleMeasures, products } from '../../db/schema.js'

export async function listByProductId(restaurantId: number, productId: number) {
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

export async function createMeasure(
  restaurantId: number,
  data: {
    productId: number
    measureName: string
    price: number
    sortOrder?: number
  },
) {
  const [p] = await db
    .select()
    .from(products)
    .where(
      and(eq(products.id, data.productId), eq(products.restaurantId, restaurantId)),
    )
  if (!p) return null
  const [row] = await db
    .insert(bottleMeasures)
    .values({
      restaurantId,
      productId: data.productId,
      measureName: data.measureName,
      price: data.price,
      sortOrder: data.sortOrder ?? 0,
    })
    .returning()
  return row
}

export async function updateMeasure(
  restaurantId: number,
  id: number,
  data: { measureName?: string; price?: number; sortOrder?: number },
) {
  const [row] = await db
    .update(bottleMeasures)
    .set({
      ...(data.measureName !== undefined
        ? { measureName: data.measureName }
        : {}),
      ...(data.price !== undefined ? { price: data.price } : {}),
      ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
    })
    .where(
      and(eq(bottleMeasures.id, id), eq(bottleMeasures.restaurantId, restaurantId)),
    )
    .returning()
  return row ?? null
}

export async function deleteMeasure(restaurantId: number, id: number) {
  const [del] = await db
    .delete(bottleMeasures)
    .where(
      and(eq(bottleMeasures.id, id), eq(bottleMeasures.restaurantId, restaurantId)),
    )
    .returning()
  return del ?? null
}

export async function findMeasureForProduct(
  restaurantId: number,
  productId: number,
  measureName: string,
) {
  const [row] = await db
    .select()
    .from(bottleMeasures)
    .where(
      and(
        eq(bottleMeasures.restaurantId, restaurantId),
        eq(bottleMeasures.productId, productId),
        eq(bottleMeasures.measureName, measureName),
      ),
    )
    .limit(1)
  return row ?? null
}
