/**
 * Copia categorías y productos desde un restaurante origen hacia Billares y La Casona Bakery:
 * - Billares: Licores (con medidas de botella), Snacks, Comida
 * - La Casona Bakery: el resto de categorías del origen
 *
 * Origen por defecto: slug `liscores`; si no existe, intenta `nfarrados`.
 * Uso:
 *   npx tsx src/db/copy-catalog-split.ts
 *   SOURCE_RESTAURANT_SLUG=la-casona-restaurant npx tsx src/db/copy-catalog-split.ts
 *
 * Requiere DATABASE_URL (dotenv).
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
  REST_SLUG_CASONA_BAKERY,
} from './seed.js'

config()

const SOURCE_CANDIDATES = ['liscores', 'nfarrados'] as const

function norm(s: string): string {
  return s.trim().toLowerCase()
}

function billaresExtraNames(): Set<string> {
  const raw = process.env.BILLARES_EXTRA_CATEGORIES?.trim()
  if (!raw) return new Set()
  return new Set(
    raw
      .split(',')
      .map((s) => norm(s))
      .filter(Boolean),
  )
}

/** Categorías que deben quedar en Billares (además de isBottleCategory). */
function goesToBillares(cat: {
  name: string
  isBottleCategory: boolean | null
}): boolean {
  if (cat.isBottleCategory) return true
  const n = norm(cat.name)
  if (billaresExtraNames().has(n)) return true
  if (n === 'licores') return true
  if (n === 'snacks' || n === 'snack') return true
  if (n === 'comida') return true
  return false
}

async function resolveRestaurantIdBySlug(
  slug: string,
): Promise<number | null> {
  const [row] = await db
    .select({ id: restaurants.id })
    .from(restaurants)
    .where(eq(restaurants.slug, slug))
    .limit(1)
  return row?.id ?? null
}

async function resolveSourceRestaurantId(): Promise<number> {
  const fromEnv = process.env.SOURCE_RESTAURANT_SLUG?.trim()
  if (fromEnv) {
    const id = await resolveRestaurantIdBySlug(fromEnv)
    if (id == null) {
      throw new Error(`Restaurante origen no encontrado: slug "${fromEnv}"`)
    }
    return id
  }
  for (const slug of SOURCE_CANDIDATES) {
    const id = await resolveRestaurantIdBySlug(slug)
    if (id != null) {
      console.log(`📌 Origen: slug "${slug}" (id ${id})`)
      return id
    }
  }
  throw new Error(
    `No se encontró restaurante origen. Cree uno con slug "liscores" o defina SOURCE_RESTAURANT_SLUG (también se prueba nfarrados).`,
  )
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
  if (existing) return existing.id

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
  console.log(`  + Categoría "${src.name}" → restaurante ${restaurantId}`)
  return inserted.id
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
    if (existing.categoryId !== categoryId) {
      await db
        .update(products)
        .set({ categoryId })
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
  console.log(`    + Producto "${src.name}"`)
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
    console.log(`      + Medida "${m.measureName}" (${m.price})`)
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const sourceId = await resolveSourceRestaurantId()
  const billaresId = await resolveRestaurantIdBySlug(REST_SLUG_BILLARES)
  const bakeryId = await resolveRestaurantIdBySlug(REST_SLUG_CASONA_BAKERY)

  if (billaresId == null) {
    throw new Error(`No existe restaurante con slug "${REST_SLUG_BILLARES}"`)
  }
  if (bakeryId == null) {
    throw new Error(`No existe restaurante con slug "${REST_SLUG_CASONA_BAKERY}"`)
  }

  const idBillares: number = billaresId
  const idBakery: number = bakeryId

  if (sourceId === idBillares || sourceId === idBakery) {
    throw new Error('El restaurante origen no puede ser el mismo que Billares o Bakery')
  }

  const srcCats = await db
    .select()
    .from(categories)
    .where(eq(categories.restaurantId, sourceId))

  if (srcCats.length === 0) {
    throw new Error(`El origen (id ${sourceId}) no tiene categorías`)
  }

  console.log(
    `\nCopiando ${srcCats.length} categorías desde origen → Billares / La Casona Bakery\n`,
  )

  let toBillares = 0
  let toBakery = 0

  for (const cat of srcCats) {
    const targetRest: number = goesToBillares(cat) ? idBillares : idBakery
    if (targetRest === idBillares) toBillares += 1
    else toBakery += 1

    const targetCatId = await ensureCategory(targetRest, cat)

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
      const targetProductId = await ensureProduct(targetRest, targetCatId, p)
      if (cat.isBottleCategory) {
        await copyMeasuresForProduct(
          targetRest,
          targetProductId,
          p.id,
          sourceId,
        )
      }
    }
  }

  console.log(
    `\n✅ Listo. Categorías enrutadas → Billares: ${toBillares}, Bakery: ${toBakery}`,
  )
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
