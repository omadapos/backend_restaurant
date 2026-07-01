/**
 * Crea el usuario `casona` en el tenant Giovanny Tabares (giovanny-tabares) si falta.
 *
 * Uso: npx tsx src/db/ensure-casona-user.ts
 */
import 'dotenv/config'
import { ensureLaCasonaDedicatedAdmin } from './seed.js'
import { pool } from './index.js'

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL no está definida')
    process.exit(1)
  }
  await ensureLaCasonaDedicatedAdmin()
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
