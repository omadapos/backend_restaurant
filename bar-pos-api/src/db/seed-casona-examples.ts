/**
 * Inserta comida ejemplo en La Casona Bakery (tenant giovanny-tabares). Idempotente.
 *
 * Uso: npm run db:seed-casona-examples
 */
import 'dotenv/config'
import { ensureTenants, seedLaCasonaExampleProducts } from './seed.js'
import { pool } from './index.js'

async function main() {
  await ensureTenants()
  await seedLaCasonaExampleProducts()
  await pool.end()
  console.log('OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
