/**
 * Elimina todas las ventas: líneas de ticket (order_items) y órdenes (orders).
 * No modifica categorías, productos, medidas, mesas, usuarios ni meseros.
 *
 * Uso: npx tsx src/db/clear-sales.ts
 */
import 'dotenv/config'
import { pool } from './index.js'

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL no está definida')
    process.exit(1)
  }

  const tenantSlug = process.env.TENANT_SLUG?.trim()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    let items
    let orders
    if (tenantSlug) {
      const t = await client.query(
        'SELECT id FROM tenants WHERE slug = $1 LIMIT 1',
        [tenantSlug],
      )
      if (t.rowCount === 0) {
        throw new Error(`Tenant no encontrado: ${tenantSlug}`)
      }
      const tid = t.rows[0].id as number
      items = await client.query(
        `DELETE FROM order_items oi USING orders o
         WHERE oi.order_id = o.id AND o.tenant_id = $1 RETURNING oi.id`,
        [tid],
      )
      orders = await client.query(
        'DELETE FROM orders WHERE tenant_id = $1 RETURNING id',
        [tid],
      )
    } else {
      items = await client.query(
        'DELETE FROM order_items RETURNING id',
      )
      orders = await client.query('DELETE FROM orders RETURNING id')
    }
    await client.query('COMMIT')
    console.log(
      `✅ Ventas vaciadas: ${items.rowCount} líneas de órdenes, ${orders.rowCount} órdenes eliminadas.`,
    )
    console.log(
      '   Catálogo, mesas y cuentas de acceso no se tocaron.',
    )
  } catch (e) {
    await client.query('ROLLBACK')
    console.error('❌ Error; se hizo ROLLBACK:', e)
    process.exit(1)
  } finally {
    client.release()
    await pool.end()
  }
}

main()
