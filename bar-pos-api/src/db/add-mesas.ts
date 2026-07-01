/**
 * Inserta 24 mesas nuevas: "Mesa N" donde N sigue al mayor número ya usado
 * en nombres que coincidan con /^Mesa (\d+)$/i (ej. Mesa 1, Mesa 12).
 *
 * Uso: TENANT_SLUG=nando-guzman RESTAURANT_SLUG=nfarrados npx tsx src/db/add-mesas.ts
 */
import 'dotenv/config'
import { and, eq } from 'drizzle-orm'
import { db, pool } from './index.js'
import { restaurants, tables, tenants } from './schema.js'

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL no está definida')
    process.exit(1)
  }

  const tenantSlug = (process.env.TENANT_SLUG || 'nando-guzman').trim()
  const restaurantSlug = (process.env.RESTAURANT_SLUG || 'nfarrados').trim()

  const [t] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, tenantSlug))
    .limit(1)
  if (!t) {
    console.error(`Tenant slug no encontrado: ${tenantSlug}`)
    process.exit(1)
  }

  const [r] = await db
    .select()
    .from(restaurants)
    .where(and(eq(restaurants.tenantId, t.id), eq(restaurants.slug, restaurantSlug)))
    .limit(1)
  if (!r) {
    console.error(`Restaurante slug no encontrado: ${restaurantSlug}`)
    process.exit(1)
  }
  const restaurantId = r.id

  const rows = await db
    .select({ name: tables.name })
    .from(tables)
    .where(eq(tables.restaurantId, restaurantId))

  let maxN = 0
  for (const { name } of rows) {
    const m = name.match(/^Mesa (\d+)$/i)
    if (m) maxN = Math.max(maxN, parseInt(m[1], 10))
  }

  const start = maxN + 1
  const toAdd = Array.from({ length: 24 }, (_, i) => ({
    restaurantId,
    name: `Mesa ${start + i}`,
    capacity: 4,
    active: true as const,
  }))

  await db.insert(tables).values(toAdd)

  console.log(
    `✅ Añadidas 24 mesas: Mesa ${start} … Mesa ${start + 23} (capacidad 4, activas)`,
  )
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
