/**
 * Genera un archivo .bat (Windows) para cada cliente que lanza BarPOS.exe
 * con su APP_KEY sin necesitar un rebuild.
 *
 * Uso:
 *   node scripts/gen-launcher.js --name "La Casona" --key "5be7a996-fddb-44a5-a0d2-6a3ca140199d"
 *   node scripts/gen-launcher.js --name "Principal"  --key "7610df99-c33f-4e08-b989-554580302fc7"
 *
 * O con npm:
 *   npm run gen-launcher -- --name "La Casona" --key "5be7a996-..."
 *
 * Genera en /launchers:
 *   Lanzar-BarPOS-LaCasona.bat   ← el cliente hace doble clic aquí
 *
 * Flujo de distribución:
 *   1. Build único:  npm run build  (sin VITE_APP_KEY)
 *   2. Por cliente:  npm run gen-launcher -- --name "X" --key "uuid"
 *   3. Entregar:     BarPOS-Setup.exe  +  Lanzar-BarPOS-X.bat  al cliente
 *   4. Cliente instala el exe y pone el .bat en el Escritorio
 */

const fs   = require('fs');
const path = require('path');

// ── Parsear argumentos ────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  const get  = (flag) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; };
  return { name: get('--name'), key: get('--key') };
}

const { name, key } = parseArgs();

if (!name || !key) {
  console.error('❌  Uso: node scripts/gen-launcher.js --name "Nombre" --key "uuid"');
  process.exit(1);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!UUID_RE.test(key)) {
  console.error('❌  El appKey debe ser un UUID válido (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)');
  process.exit(1);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function toSlug(str) {
  return str
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

// ── Generar .bat ──────────────────────────────────────────────────────────────

const slug      = toSlug(name);
const outDir    = path.join(__dirname, '..', 'launchers');
const batFile   = path.join(outDir, `Lanzar-BarPOS-${slug}.bat`);

fs.mkdirSync(outDir, { recursive: true });

// %~dp0 = carpeta donde está el .bat (el cliente pone el .bat junto al .exe)
// Si el cliente usó el instalador NSIS, el exe está en Program Files → ajustar ruta
const batContent = `@echo off
rem BarPOS - ${name}
rem Terminal POS vinculado a este restaurante (no compartir este archivo)
set APP_KEY=${key}
start "" "%~dp0BarPOS.exe"
`;

fs.writeFileSync(batFile, batContent, { encoding: 'utf8' });

console.log(`\n✅  Launcher generado: launchers/Lanzar-BarPOS-${slug}.bat`);
console.log(`    Restaurante : ${name}`);
console.log(`    APP_KEY     : ${key}`);
console.log(`\n📦  Distribución:`);
console.log(`    1. Entrega al cliente:  BarPOS-Setup.exe (instalador)`);
console.log(`    2. Entrega al cliente:  launchers/Lanzar-BarPOS-${slug}.bat`);
console.log(`    3. El cliente instala el .exe y pone el .bat en el Escritorio`);
console.log(`    4. El cliente hace doble clic en el .bat para abrir el POS\n`);
