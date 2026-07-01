/**
 * Une el catálogo de todos los locales del mismo tenant en UN solo restaurante (branch).
 * Sirve cuando antes había un solo local y el multitenant/multi-restaurante repartió el mismo
 * catálogo en varios slugs: aquí copias la unión (por nombre de categoría/producto) al destino.
 *
 * - No borra los locales de origen (revisa en el POS y luego limpia a mano si quieres).
 * - Si el producto ya existe en el destino (mismo nombre), por defecto se mantiene precio/categoría
 *   del destino; usa MERGE_OVERWRITE_PRICES=1 para actualizar precio desde el origen al fusionar.
 *
 * Uso (inferir tenant desde el restaurante destino):
 *   TARGET_RESTAURANT_SLUG=billares npx tsx src/db/merge-catalog-union.ts
 *
 * Forzar tenant:
 *   TENANT_SLUG=nando-guzman TARGET_RESTAURANT_SLUG=billares npx tsx src/db/merge-catalog-union.ts
 *
 * Toda la base (todos los restaurantes como origen, excepto el destino):
 *   MERGE_FROM_ENTIRE_DB=1 TARGET_RESTAURANT_SLUG=billares npx tsx src/db/merge-catalog-union.ts
 *
 * Requiere DATABASE_URL (.env).
 */
import { config } from 'dotenv'
import { and, eq } from 'drizzle-orm'
import { db, pool } from './index.js'
import {
  bottleMeasures,
  categories,
  products,
  restaurants,
  tenants,
} from './schema.js'

config()

const overwritePrices = process.env.MERGE_OVERWRITE_PRICES === '1'

async function ensureCategory(
  targetRestaurantId: number,
  src: typeof categories.$inferSelect,
): Promise<number> {
  const [existing] = await db
    .select()
    .from(categories)
    .where(
      and(
        eq(categories.restaurantId, targetRestaurantId),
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
      restaurantId: targetRestaurantId,
      name: src.name,
      color: src.color ?? '#6366f1',
      icon: src.icon ?? '🍹',
      sortOrder: src.sortOrder ?? 0,
      isBottleCategory: src.isBottleCategory ?? false,
      active: src.active ?? true,
    })
    .returning()
  if (!inserted) throw new Error(`No se pudo crear categoría "${src.name}"`)
  console.log(`+ Categoría en destino: "${src.name}"`)
  return inserted.id
}

function priceDiff(a: number, b: number): boolean {
  return Math.abs(a - b) > 0.001
}

async function ensureProductOnTarget(
  targetRestaurantId: number,
  targetCategoryId: number,
  src: typeof products.$inferSelect,
): Promise<number> {
  const [existing] = await db
    .select()
    .from(products)
    .where(
      and(
        eq(products.restaurantId, targetRestaurantId),
        eq(products.name, src.name),
      ),
    )
    .limit(1)
  if (existing) {
    if (overwritePrices && priceDiff(existing.price, src.price)) {
      await db
        .update(products)
        .set({ price: src.price, categoryId: targetCategoryId })
        .where(eq(products.id, existing.id))
      console.log(`  ~ Precio actualizado: "${src.name}" → ${src.price}`)
    } else if (existing.categoryId !== targetCategoryId && !overwritePrices) {
      /* mantener categoría actual en destino */
    }
    return existing.id
  }

  const [inserted] = await db
    .insert(products)
    .values({
      restaurantId: targetRestaurantId,
      categoryId: targetCategoryId,
      name: src.name,
      price: src.price,
      active: src.active ?? true,
    })
    .returning()
  if (!inserted) throw new Error(`No se pudo crear producto "${src.name}"`)
  console.log(`  + Producto: "${src.name}" (${src.price})`)
  return inserted.id
}

async function copyMeasuresIfNeeded(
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
    console.log(`    + Medida "${m.measureName}" (${m.price})`)
  }
}

async function mergeOneSourceIntoTarget(
  sourceRestaurantId: number,
  targetRestaurantId: number,
  sourceLabel: string,
): Promise<void> {
  console.log(`\n--- Origen: ${sourceLabel} (id ${sourceRestaurantId}) ---`)

  const srcCats = await db
    .select()
    .from(categories)
    .where(eq(categories.restaurantId, sourceRestaurantId))

  const sorted = [...srcCats].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
  )

  for (const cat of sorted) {
    const targetCatId = await ensureCategory(targetRestaurantId, cat)
    const prows = await db
      .select()
      .from(products)
      .where(
        and(
          eq(products.restaurantId, sourceRestaurantId),
          eq(products.categoryId, cat.id),
        ),
      )

    for (const p of prows) {
      const targetProductId = await ensureProductOnTarget(
        targetRestaurantId,
        targetCatId,
        p,
      )
      if (cat.isBottleCategory) {
        await copyMeasuresIfNeeded(
          targetRestaurantId,
          targetProductId,
          p.id,
          sourceRestaurantId,
        )
      }
    }
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const targetSlug = process.env.TARGET_RESTAURANT_SLUG?.trim()
  if (!targetSlug) {
    throw new Error(
      'Defina TARGET_RESTAURANT_SLUG (ej. billares o la-casona-restaurant)',
    )
  }

  const [target] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.slug, targetSlug))
    .limit(1)
  if (!target) {
    throw new Error(`Restaurante destino no encontrado: "${targetSlug}"`)
  }

  const fromEntireDb = process.env.MERGE_FROM_ENTIRE_DB === '1'

  let tenantId = target.tenantId
  const tenantSlugEnv = process.env.TENANT_SLUG?.trim()
  if (tenantSlugEnv && !fromEntireDb) {
    const [t] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, tenantSlugEnv))
      .limit(1)
    if (!t) throw new Error(`Tenant no encontrado: "${tenantSlugEnv}"`)
    if (t.id !== target.tenantId) {
      throw new Error(
        `El restaurante "${targetSlug}" no pertenece al tenant "${tenantSlugEnv}"`,
      )
    }
    tenantId = t.id
  }

  const [trow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, target.tenantId))
    .limit(1)

  let sources: (typeof restaurants.$inferSelect)[]
  if (fromEntireDb) {
    const all = await db.select().from(restaurants)
    sources = all
      .filter((r) => r.id !== target.id)
      .sort((a, b) => a.id - b.id)
    console.log(
      `Unión desde TODA la base → "${targetSlug}" (id ${target.id}). Destino tenant: ${trow?.name ?? target.tenantId} (${trow?.slug ?? ''})`,
    )
  } else {
    const allInTenant = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.tenantId, tenantId))
    sources = allInTenant
      .filter((r) => r.id !== target.id)
      .sort((a, b) => a.id - b.id)
    const [scopeTenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1)
    console.log(
      `Unión de catálogo → "${targetSlug}" (id ${target.id}), tenant: ${scopeTenant?.name ?? tenantId} (${scopeTenant?.slug ?? ''})`,
    )
  }

  console.log(
    `Orígenes (${sources.length}): ${sources.map((r) => r.slug).join(', ') || '(ninguno)'}`,
  )
  if (overwritePrices) {
    console.log('MERGE_OVERWRITE_PRICES=1 → se sobrescriben precios al encontrar el mismo nombre.\n')
  }

  for (const src of sources) {
    await mergeOneSourceIntoTarget(
      src.id,
      target.id,
      `${src.name} [${src.slug}]`,
    )
  }

  const total = await db
    .select()
    .from(products)
    .where(eq(products.restaurantId, target.id))

  console.log(
    `\n✅ Fin. Productos en "${targetSlug}" ahora: ${total.length}`,
  )
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
