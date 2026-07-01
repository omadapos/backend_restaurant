/**
 * Build del POS para un cliente específico con su appKey embebido.
 *
 * Uso:
 *   node scripts/build-client.js --name "La Casona" --key "5be7a996-fddb-44a5-a0d2-6a3ca140199d"
 *   node scripts/build-client.js --name "Principal"  --key "7610df99-c33f-4e08-b989-554580302fc7"
 *
 * O con npm:
 *   npm run build:client -- --name "La Casona" --key "5be7a996-..."
 *
 * Genera en /release:
 *   BarPOS-LaCasona-Setup.exe  (instalador NSIS)
 *   BarPOS-LaCasona.exe        (portable)
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// ── Parsear argumentos ────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const idx = args.indexOf(flag);
    return idx !== -1 ? args[idx + 1] : null;
  };
  return { name: get('--name'), key: get('--key') };
}

const { name, key } = parseArgs();

if (!name || !key) {
  console.error('❌  Uso: node scripts/build-client.js --name "Nombre Cliente" --key "uuid"');
  process.exit(1);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!UUID_RE.test(key)) {
  console.error('❌  El appKey debe ser un UUID válido (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)');
  process.exit(1);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** "La Casona Norte" → "LaCasonaNorte" */
function toSlug(str) {
  return str
    .normalize('NFD').replace(/\p{M}/gu, '')   // quitar acentos
    .replace(/[^a-zA-Z0-9\s]/g, '')            // solo alfanumérico
    .trim()
    .split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

function run(cmd, env = {}) {
  console.log(`\n▶  ${cmd}`);
  execSync(cmd, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
    cwd: path.join(__dirname, '..'),
  });
}

// ── Build ─────────────────────────────────────────────────────────────────────

const slug = toSlug(name);
const productName = `BarPOS ${name}`;

console.log(`\n🏗   Construyendo para: ${name}`);
console.log(`    productName : ${productName}`);
console.log(`    slug        : ${slug}`);
console.log(`    appKey      : ${key}\n`);

// 1. Limpiar dist anterior (no release — conserva builds de otros clientes)
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
  console.log('✓  dist limpio');
}

// 2. TypeScript check
run('node node_modules/typescript/bin/tsc --noEmit');
console.log('✓  TypeScript OK');

// 3. Vite build con VITE_APP_KEY embebido
run('node node_modules/vite/bin/vite.js build', {
  VITE_APP_KEY: key,
});
console.log('✓  Vite build OK');

// 4. electron-builder con productName y artifactName personalizados
const artifactName = `BarPOS-${slug}`;
run([
  'node node_modules/.bin/electron-builder',
  `--config.productName="${productName}"`,
  `--config.nsis.shortcutName="${productName}"`,
  `--config.win.artifactName="${artifactName}-\${version}.\${ext}"`,
].join(' '));

console.log(`\n✅  Build completado → release/${artifactName}-*.exe`);
