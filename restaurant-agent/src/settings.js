'use strict';

const { Pool } = require('pg');

/** Valores en memoria cargados desde PostgreSQL (vacío si no hay DB) */
let dbMap = Object.create(null);
let pool = null;
let dbReady = false;

const MASK = '••••••••••••••••';

function maskSecret(v) {
  if (!v || typeof v !== 'string') return '';
  if (v.length <= 8) return MASK;
  return `${v.slice(0, 4)}…${v.slice(-4)}`;
}

async function ensureSchema(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key         TEXT PRIMARY KEY,
      value       TEXT NOT NULL DEFAULT '',
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function refreshCache() {
  dbMap = Object.create(null);
  if (!pool) return;
  const { rows } = await pool.query('SELECT key, value FROM app_settings');
  for (const r of rows) dbMap[r.key] = r.value;
}

function fromDb(key) {
  const v = dbMap[key];
  if (v === undefined || v === '') return undefined;
  return v;
}

function getOpenAIKey() {
  return fromDb('OPENAI_API_KEY') ?? process.env.OPENAI_API_KEY;
}

function getTelnyxKey() {
  return fromDb('TELNYX_API_KEY') ?? process.env.TELNYX_API_KEY;
}

function getDomain() {
  return fromDb('DOMAIN') ?? process.env.DOMAIN ?? 'localhost';
}

function getVoice() {
  return fromDb('VOICE') ?? process.env.VOICE ?? 'alloy';
}

function getSystemPrompt() {
  return (
    fromDb('SYSTEM_PROMPT') ??
    process.env.SYSTEM_PROMPT ??
    'You are a helpful voice assistant. Keep responses concise. Greet the caller warmly when the conversation starts.'
  );
}

function getEarlyVadRms() {
  const raw = fromDb('EARLY_VAD_RMS') ?? process.env.EARLY_VAD_RMS;
  const n = raw != null ? parseInt(String(raw), 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 800;
}

function getOpenAIModel() {
  return (
    fromDb('OPENAI_MODEL') ??
    process.env.OPENAI_MODEL ??
    'gpt-4o-realtime-preview-2024-12-17'
  );
}

/** Snapshot para el dashboard (secretos enmascarados) */
function getPublicSnapshot() {
  const oa = getOpenAIKey() ?? '';
  const tx = getTelnyxKey() ?? '';
  return {
    database: dbReady,
    domain: getDomain(),
    voice: getVoice(),
    system_prompt: getSystemPrompt(),
    early_vad_rms: getEarlyVadRms(),
    openai_model: getOpenAIModel(),
    openai_api_key_set: Boolean(oa),
    telnyx_api_key_set: Boolean(tx),
    openai_api_key_masked: maskSecret(oa),
    telnyx_api_key_masked: maskSecret(tx),
    updated_at: new Date().toISOString(),
  };
}

/**
 * @param {object} body
 * @param {string} [body.system_prompt]
 * @param {string} [body.voice]
 * @param {string} [body.domain]
 * @param {string|number} [body.early_vad_rms]
 * @param {string} [body.openai_model]
 * @param {string} [body.openai_api_key]  vacío = no cambiar
 * @param {string} [body.telnyx_api_key]   vacío = no cambiar
 */
async function saveFromBody(body) {
  if (!pool) throw new Error('PostgreSQL no configurado (DATABASE_URL)');

  const upserts = [];

  if (body.system_prompt !== undefined) {
    upserts.push(['SYSTEM_PROMPT', String(body.system_prompt)]);
  }
  if (body.voice !== undefined) {
    upserts.push(['VOICE', String(body.voice).trim()]);
  }
  if (body.domain !== undefined) {
    upserts.push(['DOMAIN', String(body.domain).trim()]);
  }
  if (body.early_vad_rms !== undefined && body.early_vad_rms !== '') {
    upserts.push(['EARLY_VAD_RMS', String(body.early_vad_rms)]);
  }
  if (body.openai_model !== undefined && body.openai_model !== '') {
    upserts.push(['OPENAI_MODEL', String(body.openai_model).trim()]);
  }
  if (body.openai_api_key !== undefined && String(body.openai_api_key).trim() !== '') {
    upserts.push(['OPENAI_API_KEY', String(body.openai_api_key).trim()]);
  }
  if (body.telnyx_api_key !== undefined && String(body.telnyx_api_key).trim() !== '') {
    upserts.push(['TELNYX_API_KEY', String(body.telnyx_api_key).trim()]);
  }

  const client = await pool.connect();
  try {
    for (const [k, v] of upserts) {
      await client.query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [k, v]
      );
    }
  } finally {
    client.release();
  }

  await refreshCache();
  console.log('[SETTINGS] Configuración guardada en PostgreSQL');
}

async function init() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.warn('[SETTINGS] DATABASE_URL no definido — la config viene solo de .env; el panel no podrá guardar en BD.');
    return;
  }

  try {
    pool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    const c = await pool.connect();
    try {
      await ensureSchema(c);
    } finally {
      c.release();
    }
    await refreshCache();
    dbReady = true;
    console.log('[SETTINGS] PostgreSQL conectado y esquema listo');
  } catch (e) {
    console.error('[SETTINGS] Error conectando a PostgreSQL:', e.message);
    pool = null;
    dbReady = false;
  }
}

async function shutdown() {
  if (pool) {
    await pool.end();
    pool = null;
    dbReady = false;
  }
}

module.exports = {
  init,
  shutdown,
  refreshCache,
  getOpenAIKey,
  getTelnyxKey,
  getDomain,
  getVoice,
  getSystemPrompt,
  getEarlyVadRms,
  getOpenAIModel,
  getPublicSnapshot,
  saveFromBody,
  isDbReady: () => dbReady,
};
