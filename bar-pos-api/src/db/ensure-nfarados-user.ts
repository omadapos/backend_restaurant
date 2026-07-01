/**
 * Crea o actualiza el usuario `nfarrados` en el tenant nando-guzman (contraseña en seed.ts).
 *
 * Uso: npx tsx src/db/ensure-nfarados-user.ts
 */
import 'dotenv/config'
import { ensureNfaradosDedicatedAdmin } from './seed.js'
import { pool } from './index.js'

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL no está definida')
    process.exit(1)
  }
  await ensureNfaradosDedicatedAdmin()
  await pool.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
