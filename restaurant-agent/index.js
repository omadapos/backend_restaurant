'use strict';

require('dotenv').config();

const express    = require('express');
const http       = require('http');
const { WebSocketServer } = require('ws');
const { createCallSession } = require('./src/session');
const settings   = require('./src/settings');
const { registerAdmin } = require('./src/admin');

// =============================================================================
// index.js — Real-time Call System
//
// Stack:
//   Telnyx Media Streams (WS inbound)  ←→  Node.js bridge  ←→  OpenAI Realtime API (WS outbound)
//
// Soporta DOS modos de Telnyx:
//   • Call Control: recibe event_type=call.initiated → responde 200 → llama a la API Telnyx
//                   para contestar + activar streaming. Detectado por req.body.data.event_type
//   • TeXML:        recibe CallSid → responde con XML <Connect><Stream>
//
// Rutas:
//   POST /incoming-call      Webhook Telnyx (ambos modos)
//   WS   /media-stream       Audio bridge bidireccional
//   GET  /health             Liveness probe básico
//   GET  /health/realtime    Healthcheck detallado
// =============================================================================

// ─── Validación de variables de entorno obligatorias ─────────────────────────
const REQUIRED_ENV = ['OPENAI_API_KEY', 'TELNYX_API_KEY'];
const missing = REQUIRED_ENV.filter(k => !process.env[k]);
if (missing.length) {
  console.error(`[BOOT] Variables de entorno faltantes: ${missing.join(', ')}`);
  process.exit(1);
}

const PORT        = parseInt(process.env.PORT ?? '3000', 10);
const TELNYX_API  = 'https://api.telnyx.com/v2';

// ─── Helpers Telnyx Call Control API ─────────────────────────────────────────

async function telnyxPost(path, body = {}) {
  const res = await fetch(`${TELNYX_API}${path}`, {
    method:  'POST',
    headers: {
      Authorization:  `Bearer ${settings.getTelnyxKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Telnyx API ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function answerCall(callControlId) {
  await telnyxPost(`/calls/${callControlId}/actions/answer`);
  console.log(`[CC] Llamada contestada | call_control_id=${callControlId}`);
}

async function startStreaming(callControlId) {
  const streamUrl = `wss://${settings.getDomain()}/media-stream`;
  await telnyxPost(`/calls/${callControlId}/actions/streaming_start`, {
    stream_url:              streamUrl,
    stream_track:            'both_tracks',
    // Required to inject audio back to caller via WebSocket media events
    stream_bidirectional_mode: 'rtp',
  });
  console.log(`[CC] Streaming iniciado → ${streamUrl} | call_control_id=${callControlId}`);
}

// =============================================================================
// HTTP Server + Express
// =============================================================================

const app    = express();
const server = http.createServer(app);

app.use(express.urlencoded({ extended: false }));
app.use(express.json());

registerAdmin(app);

// ─── Sesiones activas (mapa sessionId → sesión) ───────────────────────────────
const activeSessions = new Map();

// ─── POST /incoming-call — Webhook Telnyx (Call Control + TeXML) ─────────────
//
// MODO CALL CONTROL (app Telnyx tipo "Call Control"):
//   Telnyx envía { data: { event_type: "call.initiated", payload: { call_control_id } } }
//   → respondemos 200 OK de inmediato
//   → llamamos a la API Telnyx para contestar y activar el media stream
//
// MODO TEXML (app Telnyx tipo "TeXML"):
//   Telnyx envía CallSid=... (formato Twilio-compatible)
//   → respondemos con XML <Connect><Stream>
//
app.post('/incoming-call', async (req, res) => {
  const eventType     = req.body?.data?.event_type;
  const payload       = req.body?.data?.payload ?? {};
  const callControlId = payload?.call_control_id;
  const callSid       = req.body?.CallSid;
  const isCallControl = !!eventType;

  const callId = callControlId ?? callSid ?? 'unknown';
  const mode   = isCallControl ? `CallControl(${eventType})` : 'TeXML';

  console.log(`[INCOMING] Nueva llamada | mode=${mode} | call_id=${callId} | ip=${req.ip}`);
  // Log full payload for diagnostics
  if (isCallControl && eventType === 'call.initiated') {
    console.log(`[PAYLOAD] call.initiated completo:\n${JSON.stringify(req.body, null, 2)}`);
  }

  // ── MODO CALL CONTROL ──────────────────────────────────────────────────────
  if (isCallControl) {
    // Responder 200 de inmediato — Telnyx espera ACK rápido
    res.sendStatus(200);

    try {
      if (eventType === 'call.initiated') {
        // Answer first — streaming_start must wait for call.answered state
        await answerCall(callControlId);
      } else if (eventType === 'call.answered') {
        // Call is now in answered state — safe to start media streaming
        await startStreaming(callControlId);
      } else if (eventType === 'call.hangup') {
        const dur = payload?.end_time && payload?.start_time
          ? Math.round((new Date(payload.end_time) - new Date(payload.start_time)) / 1000)
          : null;
        console.log(`[CC] Llamada terminada | call_id=${callId} | cause=${payload?.hangup_cause ?? 'unknown'} | duracion=${dur ?? '?'}s | from=${payload?.from ?? '?'} | to=${payload?.to ?? '?'}`);
      } else if (eventType === 'call.cost') {
        console.log(`[COST] Costo llamada | call_id=${callId} | costo=${payload?.cost ?? '?'} ${payload?.currency ?? ''} | duracion=${payload?.duration_secs ?? '?'}s | billing_group=${payload?.billing_group ?? '?'}`);
      } else {
        console.log(`[CC] Evento: ${eventType} | call_id=${callId}`);
      }
    } catch (err) {
      console.error(`[CC] Error al controlar llamada: ${err.message}`);
    }
    return;
  }

  // ── MODO TEXML ─────────────────────────────────────────────────────────────
  const streamUrl = `wss://${settings.getDomain()}/media-stream`;
  const texml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Response>',
    '  <Connect>',
    `    <Stream url="${streamUrl}" />`,
    '  </Connect>',
    '</Response>',
  ].join('\n');

  res.type('text/xml').send(texml);
});

// ─── GET /health — Liveness probe ────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({
    status:   'ok',
    sessions: activeSessions.size,
    uptime:   Math.round(process.uptime()),
    ts:       new Date().toISOString(),
  });
});

// ─── GET /health/realtime — Healthcheck completo ─────────────────────────────
// Verifica:
//   - Conectividad a OpenAI API (HEAD request)
//   - Estado de cada sesión activa
//   - Pipeline de audio (stats de chunks)
//   - Memoria del proceso
app.get('/health/realtime', async (_req, res) => {
  // Check OpenAI API reachability
  let openaiReachable  = false;
  let openaiLatencyMs  = null;
  let telnyxReachable  = false;
  let telnyxLatencyMs  = null;

  try {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const tid  = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch('https://api.openai.com/v1/models', {
      method:  'HEAD',
      headers: { Authorization: `Bearer ${settings.getOpenAIKey()}` },
      signal:  ctrl.signal,
    });
    clearTimeout(tid);
    openaiLatencyMs = Date.now() - t0;
    openaiReachable = r.status < 500;
  } catch { /* unreachable */ }

  try {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const tid  = setTimeout(() => ctrl.abort(), 4000);
    await fetch('https://api.telnyx.com', { method: 'HEAD', signal: ctrl.signal });
    clearTimeout(tid);
    telnyxLatencyMs = Date.now() - t0;
    telnyxReachable = true;
  } catch { /* unreachable */ }

  // Snapshot de sesiones activas
  const sessions = [];
  for (const [id, sess] of activeSessions) {
    sessions.push({
      id,
      state:            sess.getState(),
      uptimeMs:         Date.now() - sess.startedAt,
      openaiConnected:  sess.isOpenAIConnected(),
      audioStats:       sess.getAudioStats(),
    });
  }

  const mem = process.memoryUsage();

  res.json({
    status:   openaiReachable ? 'ok' : 'degraded',
    uptime:   Math.round(process.uptime()),
    openai: {
      reachable:  openaiReachable,
      latencyMs:  openaiLatencyMs,
    },
    telnyx: {
      reachable:  telnyxReachable,
      latencyMs:  telnyxLatencyMs,
    },
    activeSessions: activeSessions.size,
    sessions,
    memory: {
      rss:       `${Math.round(mem.rss / 1024 / 1024)} MB`,
      heapUsed:  `${Math.round(mem.heapUsed / 1024 / 1024)} MB`,
      heapTotal: `${Math.round(mem.heapTotal / 1024 / 1024)} MB`,
    },
    process: {
      pid:              process.pid,
      nodeVersion:      process.version,
      uvThreadpoolSize: process.env.UV_THREADPOOL_SIZE ?? '4 (no configurado)',
      nodeEnv:          process.env.NODE_ENV ?? 'development',
    },
    ts: new Date().toISOString(),
  });
});

// =============================================================================
// WebSocket Server — /media-stream (Telnyx)
// =============================================================================

const wss = new WebSocketServer({ server, path: '/media-stream' });

wss.on('connection', (ws, req) => {
  const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const clientIp  = req.headers['x-forwarded-for'] ?? req.socket.remoteAddress;

  console.log(`[WS] Telnyx conectado | sessionId=${sessionId} | ip=${clientIp}`);

  const session = createCallSession(sessionId, ws);
  activeSessions.set(sessionId, session);

  ws.on('close', (code) => {
    console.log(`[WS] Telnyx desconectado | sessionId=${sessionId} | code=${code}`);
    session.destroy();
    activeSessions.delete(sessionId);
  });

  ws.on('error', err => {
    console.error(`[WS] Error | sessionId=${sessionId} | ${err.message}`);
  });
});

// =============================================================================
// Graceful shutdown
// =============================================================================

async function shutdown(signal) {
  console.log(`[SERVER] ${signal} recibido — apagando limpiamente`);

  for (const [id, sess] of activeSessions) {
    console.log(`[SERVER] Destruyendo sesión ${id}`);
    sess.destroy();
  }
  activeSessions.clear();

  await settings.shutdown().catch(() => {});

  server.close(() => {
    console.log('[SERVER] HTTP server cerrado');
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT',  () => { void shutdown('SIGINT'); });

// Capturar uncaught exceptions para evitar crash silencioso
process.on('uncaughtException', err => {
  console.error(`[FATAL] uncaughtException: ${err.message}\n${err.stack}`);
  // No salir: PM2 reiniciará si es necesario
});

process.on('unhandledRejection', (reason) => {
  console.error(`[FATAL] unhandledRejection: ${reason}`);
});

// =============================================================================
// Start
// =============================================================================

(async function bootstrap() {
  await settings.init();

  server.listen(PORT, () => {
    const domain = settings.getDomain();
    console.log(`[SERVER] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`[SERVER] Real-time Call System iniciado`);
    console.log(`[SERVER] Puerto:            ${PORT}`);
    console.log(`[SERVER] Dominio:           ${domain}`);
    console.log(`[SERVER] PostgreSQL:        ${settings.isDbReady() ? 'conectado' : 'no (DATABASE_URL opcional)'}`);
    console.log(`[SERVER] Admin panel:       https://${domain}/admin/`);
    console.log(`[SERVER] NODE_ENV:          ${process.env.NODE_ENV ?? 'development'}`);
    console.log(`[SERVER] UV_THREADPOOL_SIZE:${process.env.UV_THREADPOOL_SIZE ?? '4 (recomendado: 64)'}`);
    console.log(`[SERVER] Webhook URL:       https://${domain}/incoming-call`);
    console.log(`[SERVER] Media Stream URL:  wss://${domain}/media-stream`);
    console.log(`[SERVER] Health check:      https://${domain}/health/realtime`);
    console.log(`[SERVER] ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  });
})();
