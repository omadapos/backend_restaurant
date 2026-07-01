import { fileURLToPath } from 'node:url'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import { and, eq, or, sql } from 'drizzle-orm'
import { db, pool } from './index.js'
import {
  categories,
  products,
  bottleMeasures,
  tables,
  tenants,
  restaurants,
  users,
  waiters,
} from './schema.js'

/** Slugs API (login: tenantSlug + restaurantSlug). */
export const SLUG_TENANT_NANDO = 'nando-guzman'
export const SLUG_TENANT_GIOVANNY = 'giovanny-tabares'
export const SLUG_TENANT_FRANCISCO = 'francisco-carvajal'

export const REST_SLUG_NFARRADOS = 'nfarrados'
export const REST_SLUG_MEDALLOBAR = 'medallobar'
export const REST_SLUG_BILLARES = 'billares'
export const REST_SLUG_CASONA_BAKERY = 'la-casona-bakery'
export const REST_SLUG_CASONA_RESTAURANT = 'la-casona-restaurant'
export const REST_SLUG_DETROIT = 'detroit'

/** Admin dashboard tenant NANDO GUZMAN (sincronizado en cada arranque vía `ensureNandoTenantAdmin`). */
const NANDO_DEFAULT_ADMIN_CREDS = {
  username: 'admin',
  passwordPlain: 'NandoAdm@2026Qk7',
} as const

/** Usuario dedicado Nfarrados (mismo stem que `restaurantSlug` nfarrados). */
const NFARRADOS_DASHBOARD_CREDS = {
  username: 'nfarrados',
  passwordPlain: 'Nfarrados@2026Zm2',
} as const

/** Admin dashboard tenant Giovanny Tabares (tenant Nando usa `NANDO_DEFAULT_ADMIN_CREDS`). */
const GIOVANNY_DASHBOARD_CREDS = {
  username: 'casona',
  passwordPlain: 'Cason@2026',
} as const

/** Admin dashboard tenant Francisco Carvajal. */
const FRANCISCO_ADMIN_CREDS = {
  username: 'francisco',
  passwordPlain: 'Detroit@2026Fc1',
} as const

const seedCategories = [
  {
    name: 'Licores',
    color: '#7c3aed',
    icon: '🥃',
    isBottleCategory: true,
    sortOrder: 1,
  },
  {
    name: 'Cervezas',
    color: '#d97706',
    icon: '🍺',
    isBottleCategory: false,
    sortOrder: 2,
  },
  {
    name: 'Cócteles',
    color: '#0891b2',
    icon: '🍹',
    isBottleCategory: false,
    sortOrder: 3,
  },
  {
    name: 'Refrescos',
    color: '#16a34a',
    icon: '🥤',
    isBottleCategory: false,
    sortOrder: 4,
  },
  {
    name: 'Agua / Sin alcohol',
    color: '#64748b',
    icon: '💧',
    isBottleCategory: false,
    sortOrder: 5,
  },
  {
    name: 'Snacks',
    color: '#dc2626',
    icon: '🍟',
    isBottleCategory: false,
    sortOrder: 6,
  },
]

const seedCategoriesNoLiquor = seedCategories.filter((c) => c.name !== 'Licores')

const seedLicores = [
  'Ron Barceló',
  'Ron Brugal',
  "Whisky Jack Daniel's",
  'Whisky Johnnie Walker Rojo',
  'Vodka Smirnoff',
  'Tequila José Cuervo',
  'Gin Beefeater',
  'Hennessy VS',
]

const defaultMeasures = [
  { measureName: 'Trago', price: 150, sortOrder: 1 },
  { measureName: 'Cuarto', price: 550, sortOrder: 2 },
  { measureName: 'Media', price: 1000, sortOrder: 3 },
  { measureName: 'Litro', price: 1800, sortOrder: 4 },
]

const seedProducts = [
  { category: 'Cervezas', name: 'Presidente', price: 120 },
  { category: 'Cervezas', name: 'Heineken', price: 150 },
  { category: 'Cervezas', name: 'Corona', price: 150 },
  { category: 'Cócteles', name: 'Mojito', price: 250 },
  { category: 'Cócteles', name: 'Piña Colada', price: 280 },
  { category: 'Cócteles', name: 'Margarita', price: 250 },
  { category: 'Refrescos', name: 'Coca-Cola', price: 80 },
  { category: 'Refrescos', name: 'Jugo de Naranja', price: 100 },
  { category: 'Agua / Sin alcohol', name: 'Agua Natural', price: 60 },
  { category: 'Snacks', name: 'Papas Fritas', price: 150 },
  { category: 'Snacks', name: 'Nachos con Queso', price: 200 },
]

const seedTables = [
  { name: 'Mesa 1', capacity: 4 },
  { name: 'Mesa 2', capacity: 4 },
  { name: 'Mesa 3', capacity: 6 },
  { name: 'Mesa 4', capacity: 4 },
  { name: 'Barra', capacity: 8 },
]

export async function ensureTenants(): Promise<void> {
  const [n] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_NANDO))
    .limit(1)
  if (!n) {
    await db.insert(tenants).values({
      name: 'NANDO GUZMAN',
      slug: SLUG_TENANT_NANDO,
      active: true,
    })
  }

  const [g] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_GIOVANNY))
    .limit(1)
  if (!g) {
    await db.insert(tenants).values({
      name: 'Giovanny Tabares',
      slug: SLUG_TENANT_GIOVANNY,
      active: true,
    })
  }

  const [f] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_FRANCISCO))
    .limit(1)
  if (!f) {
    await db.insert(tenants).values({
      name: 'Francisco Carvajal',
      slug: SLUG_TENANT_FRANCISCO,
      active: true,
    })
  }
}

/**
 * Crea el local si no existe (único por tenant + slug).
 */
export async function ensureRestaurant(
  tenantId: number,
  name: string,
  slug: string,
): Promise<number> {
  const [existing] = await db
    .select()
    .from(restaurants)
    .where(and(eq(restaurants.tenantId, tenantId), eq(restaurants.slug, slug)))
    .limit(1)
  if (existing) return existing.id

  const [row] = await db
    .insert(restaurants)
    .values({ tenantId, name, slug, active: true })
    .returning()
  console.log(`✅ Restaurante creado: ${name} (${slug})`)
  return row!.id
}

/**
 * Garantiza que un tenant tenga al menos un restaurante.
 * Si no tiene ninguno, crea uno con el mismo nombre y slug del tenant.
 * Devuelve el id del restaurante primario.
 */
export async function ensureDefaultRestaurant(tenantId: number): Promise<number> {
  const [existing] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.tenantId, tenantId))
    .limit(1)
  if (existing) return existing.id

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
  if (!tenant) throw new Error(`Tenant ${tenantId} not found`)

  const [row] = await db
    .insert(restaurants)
    .values({ tenantId, name: tenant.name, slug: tenant.slug, active: true })
    .returning()
  console.log(`✅ Restaurante creado: ${tenant.name} (${tenant.slug})`)
  return row!.id
}

async function insertTablesIfEmpty(restaurantId: number): Promise<void> {
  const existing = await db
    .select()
    .from(tables)
    .where(eq(tables.restaurantId, restaurantId))
    .limit(1)
  if (existing.length > 0) return

  await db.insert(tables).values(
    seedTables.map((t) => ({
      restaurantId,
      name: t.name,
      capacity: t.capacity,
      active: true,
    })),
  )
}

/** Categoría y platos de ejemplo para La Casona Bakery. */
const BAKERY_FOOD_CATEGORY = {
  name: 'Especiales La Casona',
  color: '#b45309',
  icon: '🏠',
  sortOrder: 99,
  isBottleCategory: false,
} as const

const BAKERY_EXAMPLE_PRODUCTS: { name: string; price: number }[] = [
  { name: 'Sancocho de res (tazón)', price: 380 },
  { name: 'Mangú tres golpes', price: 290 },
  { name: 'Mofongo relleno de camarones', price: 420 },
  { name: 'Churrasco a la parrilla', price: 520 },
  { name: 'Bandera (arroz + habichuelas + carne)', price: 350 },
  { name: 'Limonada hierbabuena 16 oz', price: 120 },
  { name: 'Pastelón de plátano maduro', price: 280 },
  { name: 'Flan de la Casona', price: 150 },
]

/**
 * Solo licores + medidas de botella + mesas (para Nfarrados).
 * @returns true si insertó datos
 */
export async function seedLiquorsOnlyForRestaurant(
  restaurantId: number,
): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const existing = await db
    .select()
    .from(categories)
    .where(eq(categories.restaurantId, restaurantId))
    .limit(1)
  if (existing.length > 0) return false

  const licoresDef = seedCategories.find((c) => c.name === 'Licores')
  if (!licoresDef) return false

  const [licoresCat] = await db
    .insert(categories)
    .values({ ...licoresDef, restaurantId })
    .returning()
  if (!licoresCat) return false

  const licorRows = await db
    .insert(products)
    .values(
      seedLicores.map((name) => ({
        restaurantId,
        categoryId: licoresCat.id,
        name,
        price: 0,
        active: true,
      })),
    )
    .returning()

  for (const p of licorRows) {
    await db.insert(bottleMeasures).values(
      defaultMeasures.map((m) => ({
        restaurantId,
        productId: p.id,
        measureName: m.measureName,
        price: m.price,
        sortOrder: m.sortOrder,
      })),
    )
  }

  await insertTablesIfEmpty(restaurantId)
  return true
}

/**
 * Cervezas, cócteles, refrescos, etc. (sin licores de botella) + mesas.
 * Para Medallobar y Billares.
 */
export async function seedBarWithoutLiquorsForRestaurant(
  restaurantId: number,
): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const existing = await db
    .select()
    .from(categories)
    .where(eq(categories.restaurantId, restaurantId))
    .limit(1)
  if (existing.length > 0) return false

  const insertedCats = await db
    .insert(categories)
    .values(seedCategoriesNoLiquor.map((c) => ({ ...c, restaurantId })))
    .returning()

  const catByName = new Map(insertedCats.map((c) => [c.name, c]))

  for (const row of seedProducts) {
    const cat = catByName.get(row.category)
    if (!cat) continue
    await db.insert(products).values({
      restaurantId,
      categoryId: cat.id,
      name: row.name,
      price: row.price,
      active: true,
    })
  }

  await insertTablesIfEmpty(restaurantId)
  return true
}

/**
 * Comida de ejemplo en La Casona Bakery. Idempotente por nombre de categoría/producto.
 */
export async function seedBakeryExampleProducts(restaurantId: number): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const [existingCat] = await db
    .select()
    .from(categories)
    .where(
      and(
        eq(categories.restaurantId, restaurantId),
        eq(categories.name, BAKERY_FOOD_CATEGORY.name),
      ),
    )
    .limit(1)

  let categoryId: number
  if (existingCat) {
    categoryId = existingCat.id
  } else {
    const [inserted] = await db
      .insert(categories)
      .values({
        restaurantId,
        name: BAKERY_FOOD_CATEGORY.name,
        color: BAKERY_FOOD_CATEGORY.color,
        icon: BAKERY_FOOD_CATEGORY.icon,
        sortOrder: BAKERY_FOOD_CATEGORY.sortOrder,
        isBottleCategory: BAKERY_FOOD_CATEGORY.isBottleCategory,
        active: true,
      })
      .returning()
    if (!inserted) return
    categoryId = inserted.id
    console.log(
      `✅ Categoría "${BAKERY_FOOD_CATEGORY.name}" creada (La Casona Bakery)`,
    )
  }

  let added = 0
  for (const p of BAKERY_EXAMPLE_PRODUCTS) {
    const [dup] = await db
      .select()
      .from(products)
      .where(
        and(eq(products.restaurantId, restaurantId), eq(products.name, p.name)),
      )
      .limit(1)
    if (dup) continue
    await db.insert(products).values({
      restaurantId,
      categoryId,
      name: p.name,
      price: p.price,
      active: true,
    })
    added += 1
  }
  if (added > 0) {
    console.log(`✅ ${added} productos comida añadidos (bakery)`)
  }
}

/**
 * @deprecated Usar `seedBakeryExampleProducts` + tenant Giovanny / local `la-casona-bakery`.
 * Mantiene compatibilidad con scripts que llaman este nombre.
 */
export async function seedLaCasonaExampleProducts(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }
  await ensureTenants()
  const [g] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_GIOVANNY))
    .limit(1)
  if (!g) return

  const bakeryId = await ensureRestaurant(
    g.id,
    'La Casona Bakery',
    REST_SLUG_CASONA_BAKERY,
  )
  await seedBakeryExampleProducts(bakeryId)
  await insertTablesIfEmpty(bakeryId)
}

/**
 * Catálogo completo demo (licores + resto) + mesas. Si ya hay categorías, no hace nada.
 * @returns true si insertó datos
 */
export async function runSeedForRestaurant(restaurantId: number): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const existing = await db
    .select()
    .from(categories)
    .where(eq(categories.restaurantId, restaurantId))
    .limit(1)
  if (existing.length > 0) {
    return false
  }

  const insertedCats = await db
    .insert(categories)
    .values(seedCategories.map((c) => ({ ...c, restaurantId })))
    .returning()

  const catByName = new Map(insertedCats.map((c) => [c.name, c]))

  const licoresCat = catByName.get('Licores')
  if (licoresCat) {
    const licorRows = await db
      .insert(products)
      .values(
        seedLicores.map((name) => ({
          restaurantId,
          categoryId: licoresCat.id,
          name,
          price: 0,
          active: true,
        })),
      )
      .returning()

    for (const p of licorRows) {
      await db.insert(bottleMeasures).values(
        defaultMeasures.map((m) => ({
          restaurantId,
          productId: p.id,
          measureName: m.measureName,
          price: m.price,
          sortOrder: m.sortOrder,
        })),
      )
    }
  }

  for (const row of seedProducts) {
    const cat = catByName.get(row.category)
    if (!cat) continue
    await db.insert(products).values({
      restaurantId,
      categoryId: cat.id,
      name: row.name,
      price: row.price,
      active: true,
    })
  }

  await insertTablesIfEmpty(restaurantId)

  return true
}

/** Seed mínimo: tenant Nando, local Nfarrados (solo licores). */
export async function runSeed(): Promise<boolean> {
  await ensureTenants()
  const [n] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_NANDO))
    .limit(1)
  if (!n) return false
  const restaurantId = await ensureRestaurant(
    n.id,
    'Nfarrados',
    REST_SLUG_NFARRADOS,
  )
  return seedLiquorsOnlyForRestaurant(restaurantId)
}

type TenantUserCreds = { username: string; passwordPlain: string }

/** Crea el primer usuario admin del tenant si la tabla de usuarios de ese tenant está vacía. */
export async function seedDefaultUserForTenant(
  tenantId: number,
  creds: TenantUserCreds = {
    username: NANDO_DEFAULT_ADMIN_CREDS.username,
    passwordPlain: NANDO_DEFAULT_ADMIN_CREDS.passwordPlain,
  },
): Promise<void> {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.tenantId, tenantId))
    .limit(1)
  if (existing.length > 0) return

  const hash = await bcrypt.hash(creds.passwordPlain, 10)
  await db.insert(users).values({
    tenantId,
    username: creds.username,
    passwordHash: hash,
    role: 'admin',
    active: true,
  })
  const [t] = await db
    .select({ name: tenants.name })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
  console.log(
    `✅ Usuario admin creado (${t?.name ?? 'tenant'}) — usuario: ${creds.username} / password: ${creds.passwordPlain}`,
  )
}

/**
 * Crea o actualiza el usuario `admin` en tenant nando-guzman (contraseña en `NANDO_DEFAULT_ADMIN_CREDS`).
 */
export async function ensureNandoTenantAdmin(): Promise<void> {
  const [n] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_NANDO))
    .limit(1)
  if (!n) return

  const hash = await bcrypt.hash(NANDO_DEFAULT_ADMIN_CREDS.passwordPlain, 10)
  const [existing] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.tenantId, n.id),
        sql`lower(${users.username}) = 'admin'`,
      ),
    )
    .limit(1)

  if (existing) {
    await db
      .update(users)
      .set({ passwordHash: hash })
      .where(eq(users.id, existing.id))
    console.log(
      `✅ Admin Nando — usuario: ${NANDO_DEFAULT_ADMIN_CREDS.username} / password: ${NANDO_DEFAULT_ADMIN_CREDS.passwordPlain}`,
    )
    return
  }

  await db.insert(users).values({
    tenantId: n.id,
    username: NANDO_DEFAULT_ADMIN_CREDS.username,
    passwordHash: hash,
    role: 'admin',
    active: true,
  })
  console.log(
    `✅ Admin Nando — usuario: ${NANDO_DEFAULT_ADMIN_CREDS.username} / password: ${NANDO_DEFAULT_ADMIN_CREDS.passwordPlain}`,
  )
}

/**
 * Usuario `nfarrados` en tenant NANDO GUZMAN (antes se usó typo `nfarados`; se unifica al slug).
 */
export async function ensureNfaradosDedicatedAdmin(): Promise<void> {
  const [n] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_NANDO))
    .limit(1)
  if (!n) return

  const hash = await bcrypt.hash(NFARRADOS_DASHBOARD_CREDS.passwordPlain, 10)
  const [existing] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.tenantId, n.id),
        or(
          sql`lower(${users.username}) = 'nfarrados'`,
          sql`lower(${users.username}) = 'nfarados'`,
        ),
      ),
    )
    .limit(1)

  if (existing) {
    await db
      .update(users)
      .set({
        username: NFARRADOS_DASHBOARD_CREDS.username,
        passwordHash: hash,
      })
      .where(eq(users.id, existing.id))
    console.log(
      `✅ Usuario Nfarrados — usuario: ${NFARRADOS_DASHBOARD_CREDS.username} / password: ${NFARRADOS_DASHBOARD_CREDS.passwordPlain}`,
    )
    return
  }

  await db.insert(users).values({
    tenantId: n.id,
    username: NFARRADOS_DASHBOARD_CREDS.username,
    passwordHash: hash,
    role: 'admin',
    active: true,
  })
  console.log(
    `✅ Usuario Nfarrados — usuario: ${NFARRADOS_DASHBOARD_CREDS.username} / password: ${NFARRADOS_DASHBOARD_CREDS.passwordPlain}`,
  )
}

/**
 * Usuario dedicado `casona` en tenant Giovanny Tabares si aún no existe.
 */
export async function ensureLaCasonaDedicatedAdmin(): Promise<void> {
  const [g] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_GIOVANNY))
    .limit(1)
  if (!g) return

  const [existing] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.tenantId, g.id),
        eq(users.username, GIOVANNY_DASHBOARD_CREDS.username),
      ),
    )
    .limit(1)
  if (existing) return

  const hash = await bcrypt.hash(GIOVANNY_DASHBOARD_CREDS.passwordPlain, 10)
  await db.insert(users).values({
    tenantId: g.id,
    username: GIOVANNY_DASHBOARD_CREDS.username,
    passwordHash: hash,
    role: 'admin',
    active: true,
  })
  console.log(
    `✅ Usuario dedicado Giovanny Tabares — usuario: ${GIOVANNY_DASHBOARD_CREDS.username} / password: ${GIOVANNY_DASHBOARD_CREDS.passwordPlain}`,
  )
}

/**
 * Usuario dedicado `francisco` en tenant Francisco Carvajal si aún no existe.
 */
export async function ensureFranciscoTenantAdmin(): Promise<void> {
  const [f] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_FRANCISCO))
    .limit(1)
  if (!f) return

  const [existing] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.tenantId, f.id),
        eq(users.username, FRANCISCO_ADMIN_CREDS.username),
      ),
    )
    .limit(1)
  if (existing) return

  const hash = await bcrypt.hash(FRANCISCO_ADMIN_CREDS.passwordPlain, 10)
  await db.insert(users).values({
    tenantId: f.id,
    username: FRANCISCO_ADMIN_CREDS.username,
    passwordHash: hash,
    role: 'admin',
    active: true,
  })
  console.log(
    `✅ Admin Francisco Carvajal — usuario: ${FRANCISCO_ADMIN_CREDS.username} / password: ${FRANCISCO_ADMIN_CREDS.passwordPlain}`,
  )
}

export async function seedDefaultUser(): Promise<void> {
  await ensureTenants()
  const [n] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_NANDO))
    .limit(1)
  if (n) await seedDefaultUserForTenant(n.id)
}

export async function seedWaitersForRestaurant(restaurantId: number): Promise<void> {
  const existing = await db
    .select()
    .from(waiters)
    .where(eq(waiters.restaurantId, restaurantId))
    .limit(1)
  if (existing.length > 0) return

  const demo = [
    { name: 'María', code: 'M01', pin: '1111' },
    { name: 'Carlos', code: 'C02', pin: '2222' },
    { name: 'Ana', code: 'A03', pin: '3333' },
  ] as const

  for (const row of demo) {
    const pinHash = await bcrypt.hash(row.pin, 10)
    await db.insert(waiters).values({
      restaurantId,
      name: row.name,
      code: row.code,
      pinHash,
      active: true,
    })
  }

  const [r] = await db
    .select({ name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1)
  console.log(
    `✅ Meseros demo (${r?.name ?? 'restaurante'}) — PINs: María 1111, Carlos 2222, Ana 3333`,
  )
}

export async function runStartupSeeds(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }
  await ensureTenants()

  const [nando] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_NANDO))
    .limit(1)
  const [giovanny] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_GIOVANNY))
    .limit(1)
  const [francisco] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, SLUG_TENANT_FRANCISCO))
    .limit(1)

  if (!nando || !giovanny || !francisco) {
    throw new Error('Tenants nando-guzman, giovanny-tabares o francisco-carvajal no encontrados')
  }

  const idNfarrados = await ensureRestaurant(
    nando.id,
    'Nfarrados',
    REST_SLUG_NFARRADOS,
  )
  const idMedallobar = await ensureRestaurant(
    nando.id,
    'Medallobar',
    REST_SLUG_MEDALLOBAR,
  )
  const idBillares = await ensureRestaurant(
    nando.id,
    'Billares',
    REST_SLUG_BILLARES,
  )
  const idBakery = await ensureRestaurant(
    giovanny.id,
    'La Casona Bakery',
    REST_SLUG_CASONA_BAKERY,
  )
  const idRestaurant = await ensureRestaurant(
    giovanny.id,
    'La Casona Restaurant',
    REST_SLUG_CASONA_RESTAURANT,
  )
  const idDetroit = await ensureRestaurant(
    francisco.id,
    'Detroit',
    REST_SLUG_DETROIT,
  )

  if (await seedLiquorsOnlyForRestaurant(idNfarrados)) {
    console.log('✅ Catálogo licores (Nfarrados)')
  }
  if (await seedBarWithoutLiquorsForRestaurant(idMedallobar)) {
    console.log('✅ Catálogo bar sin licores de botella (Medallobar)')
  }
  if (await seedBarWithoutLiquorsForRestaurant(idBillares)) {
    console.log('✅ Catálogo bar sin licores de botella (Billares)')
  }

  await seedBakeryExampleProducts(idBakery)
  await insertTablesIfEmpty(idBakery)

  if (await runSeedForRestaurant(idRestaurant)) {
    console.log('✅ Catálogo completo demo (La Casona Restaurant)')
  }
  if (await runSeedForRestaurant(idDetroit)) {
    console.log('✅ Catálogo completo demo (Detroit)')
  }

  await ensureNandoTenantAdmin()
  await ensureNfaradosDedicatedAdmin()
  await seedDefaultUserForTenant(giovanny.id, {
    username: GIOVANNY_DASHBOARD_CREDS.username,
    passwordPlain: GIOVANNY_DASHBOARD_CREDS.passwordPlain,
  })
  await ensureLaCasonaDedicatedAdmin()
  await ensureFranciscoTenantAdmin()

  for (const rid of [
    idNfarrados,
    idMedallobar,
    idBillares,
    idBakery,
    idRestaurant,
    idDetroit,
  ]) {
    await seedWaitersForRestaurant(rid)
  }
}

/** Standalone seed script */
async function main() {
  const { config } = await import('dotenv')
  config()
  await runStartupSeeds()
  const [c] = await db.select().from(categories).limit(1)
  if (!c) {
    console.error('Seed failed')
    process.exit(1)
  }
  console.log('Seed completed')
  await pool.end()
}

const isMain =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) ===
    path.resolve(process.argv[1])
if (isMain) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
