import { and, asc, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { categories } from '../../db/schema.js'

export async function listActiveCategories(restaurantId: number) {
  return db
    .select()
    .from(categories)
    .where(and(eq(categories.restaurantId, restaurantId), eq(categories.active, true)))
    .orderBy(asc(categories.sortOrder), asc(categories.id))
}

export type PrintStation = 'bar' | 'kitchen' | 'none'

export async function createCategory(
  restaurantId: number,
  data: {
    name: string
    color?: string
    icon?: string
    sortOrder?: number
    isBottleCategory?: boolean
    printStation?: PrintStation
  },
) {
  const [row] = await db
    .insert(categories)
    .values({
      restaurantId,
      name: data.name,
      color: data.color ?? '#6366f1',
      icon: data.icon ?? '🍹',
      sortOrder: data.sortOrder ?? 0,
      isBottleCategory: data.isBottleCategory ?? false,
      printStation: data.printStation ?? 'bar',
      active: true,
    })
    .returning()
  return row
}

export async function updateCategory(
  restaurantId: number,
  id: number,
  data: {
    name?: string
    color?: string
    icon?: string
    sortOrder?: number
    isBottleCategory?: boolean
    printStation?: PrintStation
  },
) {
  const [row] = await db
    .update(categories)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.color !== undefined ? { color: data.color } : {}),
      ...(data.icon !== undefined ? { icon: data.icon } : {}),
      ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      ...(data.isBottleCategory !== undefined ? { isBottleCategory: data.isBottleCategory } : {}),
      ...(data.printStation !== undefined ? { printStation: data.printStation } : {}),
    })
    .where(and(eq(categories.id, id), eq(categories.restaurantId, restaurantId)))
    .returning()
  return row ?? null
}

export async function toggleCategoryActive(restaurantId: number, id: number) {
  const [current] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.restaurantId, restaurantId)))
  if (!current) return null
  const [row] = await db
    .update(categories)
    .set({ active: !current.active })
    .where(and(eq(categories.id, id), eq(categories.restaurantId, restaurantId)))
    .returning()
  return row
}

export async function getCategoryById(restaurantId: number, id: number) {
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.restaurantId, restaurantId)))
  return row ?? null
}

export async function deleteCategory(restaurantId: number, id: number) {
  const [row] = await db
    .delete(categories)
    .where(and(eq(categories.id, id), eq(categories.restaurantId, restaurantId)))
    .returning()
  return row ?? null
}
