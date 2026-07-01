/**
 * Copia todo el catálogo (categorías, productos, medidas de botella) de un restaurante a otro.
 * Por defecto: la-casona-restaurant → billares
 *
 *   npx tsx src/db/sync-restaurant-catalog.ts
 *   SOURCE_RESTAURANT_SLUG=... TARGET_RESTAURANT_SLUG=... npx tsx src/db/sync-restaurant-catalog.ts
 */
import { config } from 'dotenv'
import { and, eq } from 'drizzle-orm'
import { db, pool } from './index.js'
import {
  bottleMeasures,
  categories,
  products,
  restaurants,
} from './schema.js'
import {
  REST_SLUG_BILLARES,
  REST_SLUG_CASONA_RESTAURANT,
} from './seed.js'

config()

async function restaurantIdBySlug(slug: string): Promise<number> {
  const [row] = await db
    .select({ id: restaurants.id })
    .from(restaurants)
    .where(eq(restaurants.slug, slug))
    .limit(1)
  if (!row) throw new Error(`Restaurante no encontrado: slug "${slug}"`)
  return row.id
}

async function ensureCategory(
  restaurantId: number,
  src: typeof categories.$inferSelect,
): Promise<number> {
  const [existing] = await db
    .select()
    .from(categories)
    .where(
      and(
        eq(categories.restaurantId, restaurantId),
        eq(categories.name, src.name),
      ),
    )
    .limit(1)
  if (existing) {
    await db
      .update(categories)
      .set({
        color: src.color ?? existing.color,
        icon: src.icon ?? existing.icon,
        sortOrder: src.sortOrder ?? existing.sortOrder,
        isBottleCategory: src.isBottleCategory ?? existing.isBottleCategory,
        active: src.active ?? existing.active,
      })
      .where(eq(categories.id, existing.id))
    return existing.id
  }

  const [inserted] = await db
    .insert(categories)
    .values({
      restaurantId,
      name: src.name,
      color: src.color ?? '#6366f1',
      icon: src.icon ?? '🍹',
      sortOrder: src.sortOrder ?? 0,
      isBottleCategory: src.isBottleCategory ?? false,
      active: src.active ?? true,
    })
    .returning()
  if (!inserted) throw new Error(`No se pudo crear categoría "${src.name}"`)
  console.log(`+ Categoría "${src.name}"`)
  return inserted.id
}

function priceDiff(a: number, b: number): boolean {
  return Math.abs(a - b) > 0.001
}

async function ensureProduct(
  restaurantId: number,
  categoryId: number,
  src: typeof products.$inferSelect,
): Promise<number> {
  const [existing] = await db
    .select()
    .from(products)
    .where(
      and(
        eq(products.restaurantId, restaurantId),
        eq(products.name, src.name),
      ),
    )
    .limit(1)
  if (existing) {
    if (
      existing.categoryId !== categoryId ||
      priceDiff(existing.price, src.price)
    ) {
      await db
        .update(products)
        .set({ categoryId, price: src.price })
        .where(eq(products.id, existing.id))
    }
    return existing.id
  }

  const [inserted] = await db
    .insert(products)
    .values({
      restaurantId,
      categoryId,
      name: src.name,
      price: src.price,
      active: src.active ?? true,
    })
    .returning()
  if (!inserted) throw new Error(`No se pudo crear producto "${src.name}"`)
  console.log(`  + Producto "${src.name}"`)
  return inserted.id
}

async function copyMeasuresForProduct(
  targetRestaurantId: number,
  targetProductId: number,
  sourceProductId: number,
  sourceRestaurantId: number,
): Promise<void> {
  const srcMeasures = await db
    .select()
    .from(bottleMeasures)
    .where(
      and(
        eq(bottleMeasures.restaurantId, sourceRestaurantId),
        eq(bottleMeasures.productId, sourceProductId),
      ),
    )

  if (srcMeasures.length === 0) return

  const existing = await db
    .select({ measureName: bottleMeasures.measureName })
    .from(bottleMeasures)
    .where(
      and(
        eq(bottleMeasures.restaurantId, targetRestaurantId),
        eq(bottleMeasures.productId, targetProductId),
      ),
    )
  const have = new Set(existing.map((r) => r.measureName))

  for (const m of srcMeasures) {
    if (have.has(m.measureName)) continue
    await db.insert(bottleMeasures).values({
      restaurantId: targetRestaurantId,
      productId: targetProductId,
      measureName: m.measureName,
      price: m.price,
      sortOrder: m.sortOrder ?? 0,
    })
    console.log(`    + Medida "${m.measureName}" → ${m.price}`)
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const sourceSlug =
    process.env.SOURCE_RESTAURANT_SLUG?.trim() || REST_SLUG_CASONA_RESTAURANT
  const targetSlug =
    process.env.TARGET_RESTAURANT_SLUG?.trim() || REST_SLUG_BILLARES

  const sourceId = await restaurantIdBySlug(sourceSlug)
  const targetId = await restaurantIdBySlug(targetSlug)

  if (sourceId === targetId) {
    throw new Error('Origen y destino no pueden ser el mismo restaurante')
  }

  console.log(`Sincronizando catálogo: ${sourceSlug} (id ${sourceId}) → ${targetSlug} (id ${targetId})\n`)

  const srcCats = await db
    .select()
    .from(categories)
    .where(eq(categories.restaurantId, sourceId))

  if (srcCats.length === 0) {
    throw new Error('El restaurante origen no tiene categorías')
  }

  for (const cat of srcCats) {
    const targetCatId = await ensureCategory(targetId, cat)
    const prows = await db
      .select()
      .from(products)
      .where(
        and(
          eq(products.restaurantId, sourceId),
          eq(products.categoryId, cat.id),
        ),
      )

    for (const p of prows) {
      const targetProductId = await ensureProduct(targetId, targetCatId, p)
      if (cat.isBottleCategory) {
        await copyMeasuresForProduct(
          targetId,
          targetProductId,
          p.id,
          sourceId,
        )
      }
    }
  }

  console.log('\n✅ Sincronización terminada')
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
