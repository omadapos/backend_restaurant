'use strict';

const WebSocket = require('ws');
const { computeRms } = require('./audio');
const settings = require('./settings');

// =============================================================================
// src/session.js — Call Session
//
// Gestiona una llamada completa:
//   • State machine con logging detallado
//   • Turn-taking adaptativo (hold, VAD temprano, barge-in)
//   • Auto-reset watchdog (PROCESSING/AI_SPEAKING >5s sin audio)
//   • Audio pipeline Telnyx ↔ OpenAI sin buffering
// =============================================================================

// ─── Estados ──────────────────────────────────────────────────────────────────
const STATE = Object.freeze({
  IDLE:         'IDLE',
  LISTENING:    'LISTENING',
  USER_SPEAKING:'USER_SPEAKING',
  HOLD:         'HOLD',
  PROCESSING:   'PROCESSING',
  AI_SPEAKING:  'AI_SPEAKING',
});

// ─── Constantes ───────────────────────────────────────────────────────────────
const WATCHDOG_MS         = 5000;   // reset si AI no envía audio en 5s
const BARGE_IN_LEAD_MS    = 150;    // ventaja aproximada del VAD cliente vs servidor
const FILLER_MS           = 150;    // silencio/filler antes de confirmar barge-in

/**
 * Calcula el hold adaptativo según duración del utterance.
 *   < 1.2 s → 500 ms  (respuesta corta, usuario espera pronto)
 *   1.2–2 s → 300 ms
 *   > 2 s   → 180 ms  (utterance largo, AI puede empezar más rápido)
 */
function calcHoldMs(utteranceMs) {
  if (utteranceMs < 1200) return 500;
  if (utteranceMs < 2000) return 300;
  return 180;
}

// =============================================================================
// createCallSession
// =============================================================================

/**
 * Crea y retorna una sesión de llamada.
 *
 * @param {string}    sessionId  ID único de la sesión
 * @param {WebSocket} telnyxWs   Socket WebSocket de Telnyx (ya conectado)
 * @returns {object}             API pública de la sesión
 */
function createCallSession(sessionId, telnyxWs) {
  // ── Estado ────────────────────────────────────────────────────────────────
  let state      = STATE.IDLE;
  let streamSid  = null;
  let openaiWs   = null;
  const startedAt = Date.now();

  // ── Timing ────────────────────────────────────────────────────────────────
  let utteranceStartAt  = null;   // cuando el usuario empezó a hablar
  let silenceStartAt    = null;   // cuando se detectó el silencio final
  let responseCreateAt  = null;   // cuando enviamos response.create
  let firstAudioAt      = null;   // cuando llegó el primer chunk de OpenAI
  let lastAudioSentAt   = null;   // último chunk enviado a Telnyx
  let _lastVoiceAt      = null;   // última actividad de voz detectada (cliente VAD)
  let activeResponseId  = null;   // ID de respuesta activa en OpenAI (evita doble response.create)
  let greetingSent      = false;  // enviar greeting solo una vez, tras session.updated

  // ── Timers ────────────────────────────────────────────────────────────────
  let watchdogTimer = null;
  let holdTimer     = null;
  let fillerTimer   = null;

  // ── Buffer de audio pre-conexión OpenAI ───────────────────────────────────
  // Mientras OpenAI WS no está listo (estado IDLE), guardamos hasta 50 chunks
  // para no perder el primer segundo de audio del caller.
  const preopenBuf = [];
  const PREOPENBUF_MAX = 150;  // ~3s de audio (150 × 20ms) — cubre conexión lenta a OpenAI

  // ── Estadísticas de audio ─────────────────────────────────────────────────
  const audioStats = {
    chunksFromTelnyx:  0,
    chunksToOpenAI:    0,
    chunksFromOpenAI:  0,
    chunksToTelnyx:    0,
    bytesFromTelnyx:   0,
    bytesToTelnyx:     0,
  };

  // ==========================================================================
  // State machine
  // ==========================================================================

  function setState(newState) {
    if (state === newState) return;
    const prev = state;
    state = newState;
    log('STATE', `${prev} → ${newState}`);

    if (newState === STATE.PROCESSING || newState === STATE.AI_SPEAKING) {
      armWatchdog();
    } else {
      clearWatchdog();
    }
  }

  // ==========================================================================
  // Watchdog / Auto-reset
  // ==========================================================================

  function armWatchdog() {
    clearWatchdog();
    watchdogTimer = setTimeout(fireWatchdog, WATCHDOG_MS);
  }

  function clearWatchdog() {
    if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
  }

  function touchWatchdog() {
    // Llama en cada chunk de audio enviado a Telnyx para reiniciar el timer
    lastAudioSentAt = Date.now();
    if (state === STATE.AI_SPEAKING) armWatchdog();
  }

  function fireWatchdog() {
    if (state !== STATE.PROCESSING && state !== STATE.AI_SPEAKING) return;
    const since = Date.now() - (lastAudioSentAt ?? startedAt);
    log('AUTO-RESET',
      `No audio recibido en ${WATCHDOG_MS}ms → forzando LISTENING` +
      ` (estado previo: ${state}, sin audio: ${since}ms)`
    );
    _lastVoiceAt = null;
    
    cancelHold();
    cancelFiller();
    sendToOpenAI({ type: 'response.cancel' });
    setState(STATE.LISTENING);
  }

  // ==========================================================================
  // OpenAI WebSocket
  // ==========================================================================

  function connectOpenAI() {
    const model = settings.getOpenAIModel();
    const wsUrl = `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;
    const apiKey = settings.getOpenAIKey();
    openaiWs = new WebSocket(wsUrl, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'OpenAI-Beta': 'realtime=v1',
      },
    });

    openaiWs.on('open', () => {
      log('OPENAI', 'WebSocket conectado');
      sendToOpenAI({
        type: 'session.update',
        session: {
          // g711_ulaw: pass Telnyx audio directly, no PCM16 conversion needed
          input_audio_format:  'g711_ulaw',
          output_audio_format: 'g711_ulaw',
          input_audio_transcription: { model: 'whisper-1' },
          turn_detection: {
            type:                'server_vad',
            threshold:           0.5,
            prefix_padding_ms:   300,
            silence_duration_ms: 500,
          },
          instructions: settings.getSystemPrompt(),
          voice:       settings.getVoice(),
          temperature: 0.8,
          max_response_output_tokens: 'inf',
          modalities: ['text', 'audio'],
        },
      });

      // Drain pre-open buffer now — greeting will fire after session.updated confirms config
      if (preopenBuf.length > 0) {
        log('OPENAI', `Draining pre-open buffer: ${preopenBuf.length} chunks`);
        for (const chunk of preopenBuf) {
          openaiWs.send(JSON.stringify({
            type:  'input_audio_buffer.append',
            audio: chunk.toString('base64'),
          }));
          audioStats.chunksToOpenAI++;
        }
        preopenBuf.length = 0;
      }
      // Greeting + state transition happen in session.updated handler below
    });

    openaiWs.on('message', handleOpenAIEvent);

    openaiWs.on('close', (code, reason) => {
      log('OPENAI', `WebSocket cerrado | code=${code} reason=${reason.toString()}`);
      openaiWs = null;
    });

    openaiWs.on('error', err => {
      log('OPENAI', `Error: ${err.message}`, 'error');
    });
  }

  function sendToOpenAI(msg) {
    if (openaiWs?.readyState === WebSocket.OPEN) {
      openaiWs.send(JSON.stringify(msg));
    }
  }

  // ==========================================================================
  // Handle OpenAI Realtime API events
  // ==========================================================================

  function handleOpenAIEvent(raw) {
    let event;
    try { event = JSON.parse(raw); } catch { return; }

    switch (event.type) {

      // ── Server VAD: voz detectada ─────────────────────────────────────────
      case 'input_audio_buffer.speech_started': {
        _lastVoiceAt = Date.now();

        if (state === STATE.AI_SPEAKING) {
          const aiElapsed = Date.now() - (lastAudioSentAt ?? Date.now());
          log('BARGE-IN', `Server VAD interrumpe AI → cancelar TTS (AI llevaba ~${aiElapsed}ms)`);
          cancelFiller();
          cancelHold();
          silenceStartAt   = null;   // reset so next perceived_response_start is accurate
          utteranceStartAt = Date.now();
          sendToOpenAI({ type: 'response.cancel' });
          setState(STATE.USER_SPEAKING);
        } else if (state === STATE.LISTENING || state === STATE.HOLD) {
          log('VAD', 'USER_STARTED_SPEAKING');
          cancelFiller();
          cancelHold();
          utteranceStartAt = utteranceStartAt ?? Date.now();
          silenceStartAt   = null;
          setState(STATE.USER_SPEAKING);
        }
        break;
      }

      // ── Server VAD: silencio detectado ────────────────────────────────────
      case 'input_audio_buffer.speech_stopped': {
        if (state !== STATE.USER_SPEAKING) break;

        const utteranceDuration = Date.now() - (utteranceStartAt ?? Date.now());
        const holdMs = calcHoldMs(utteranceDuration);
        silenceStartAt = Date.now();

        log('VAD',  `SILENCE chunk | utterance=${utteranceDuration}ms`);
        log('HOLD', `Scheduling hold ${holdMs}ms`);

        setState(STATE.HOLD);

        holdTimer = setTimeout(() => {
          if (state !== STATE.HOLD) return;
          const elapsed = Date.now() - silenceStartAt;
          log('HOLD', `Hold elapsed ${elapsed}ms → response.create`);

          if (silenceStartAt) {
            log('LATENCY', `silence_to_response_create=${Date.now() - silenceStartAt}ms`);
          }

          // Skip if OpenAI already auto-created a response (server VAD)
          if (activeResponseId) {
            log('HOLD', `Skipping response.create — activeResponseId=${activeResponseId}`);
            utteranceStartAt = null;
            setState(STATE.PROCESSING);
            return;
          }

          responseCreateAt = Date.now();
          utteranceStartAt = null;
          sendToOpenAI({ type: 'response.create' });
          setState(STATE.PROCESSING);
        }, holdMs);

        break;
      }

      // ── OpenAI empieza a procesar ─────────────────────────────────────────
      case 'response.created': {
        activeResponseId = event.response?.id ?? 'unknown';
        log('TTS', `AI_STARTED_SPEAKING (response created) | id=${activeResponseId}`);
        // Ensure state allows audio.delta — server VAD can auto-create responses
        // while we're in LISTENING or HOLD state
        if (state !== STATE.AI_SPEAKING && state !== STATE.PROCESSING) {
          setState(STATE.PROCESSING);
        }
        break;
      }

      // ── Audio delta de OpenAI (PCM16 24kHz base64) ────────────────────────
      case 'response.audio.delta': {
        if (!event.delta || !event.delta.length) break;
        if (state !== STATE.PROCESSING && state !== STATE.AI_SPEAKING) break;

        if (state === STATE.PROCESSING) {
          firstAudioAt = Date.now();
          setState(STATE.AI_SPEAKING);

          if (responseCreateAt) {
            log('LATENCY', `response_create_to_first_audio=${firstAudioAt - responseCreateAt}ms`);
          }
          if (silenceStartAt) {
            log('LATENCY', `perceived_response_start=${firstAudioAt - silenceStartAt}ms`);
          }
        }

        // OpenAI sends g711_ulaw directly — forward to Telnyx without conversion
        audioStats.chunksFromOpenAI++;

        if (telnyxWs.readyState === WebSocket.OPEN) {
          telnyxWs.send(JSON.stringify({
            event: 'media',
            media: { payload: event.delta },   // already base64 g711_ulaw
          }));
          audioStats.chunksToTelnyx++;
          audioStats.bytesToTelnyx += Buffer.byteLength(event.delta, 'base64');
          touchWatchdog();
        }
        break;
      }

      // ── Transcripción (informativa, no bloquea flujo) ─────────────────────
      case 'conversation.item.input_audio_transcription.completed': {
        if (event.transcript) {
          log('TRANSCRIPT', `User: "${event.transcript.trim()}"`);
        }
        break;
      }

      // ── Respuesta completada ──────────────────────────────────────────────
      case 'response.done': {
        log('TTS', 'AI response done');
        activeResponseId = null;
        
        if (state === STATE.AI_SPEAKING || state === STATE.PROCESSING) {
          setState(STATE.LISTENING);
        }
        break;
      }

      // ── Respuesta cancelada (barge-in o manual) ───────────────────────────
      case 'response.cancelled': {
        log('TTS', 'AI_INTERRUPTED / CANCELLED');
        activeResponseId = null;
        
        if (state !== STATE.USER_SPEAKING) {
          setState(STATE.LISTENING);
        }
        break;
      }

      // ── Error de API ──────────────────────────────────────────────────────
      case 'error': {
        log('OPENAI', `API Error: ${JSON.stringify(event.error)}`, 'error');
        break;
      }

      // ── Sesión creada (confirmación inicial) ─────────────────────────────
      case 'session.created': {
        log('OPENAI', 'session.created OK');
        break;
      }

      // ── Sesión configurada — ahora sí es seguro pedir el greeting ─────────
      case 'session.updated': {
        log('OPENAI', 'session.updated OK');
        if (!greetingSent) {
          greetingSent = true;
          log('OPENAI', 'Triggering initial greeting (session ready)');
          sendToOpenAI({ type: 'response.create' });
          setState(STATE.PROCESSING);
        }
        break;
      }

      // ── Eventos de buffer de audio ────────────────────────────────────────
      case 'input_audio_buffer.committed':
      case 'input_audio_buffer.cleared': {
        log('OPENAI', event.type);
        break;
      }

      // ── Respuesta creada / item añadido ───────────────────────────────────
      case 'response.output_item.added':
      case 'response.content_part.added': {
        log('OPENAI', `${event.type}`);
        break;
      }

      // ── Audio transcripción AI (for debugging) ────────────────────────────
      case 'response.audio_transcript.delta':
        break; // high-frequency, skip logging

      case 'response.audio_transcript.done': {
        if (event.transcript) log('TRANSCRIPT', `AI: "${event.transcript.trim()}"`);
        break;
      }
    }
  }

  // ==========================================================================
  // Handle Telnyx WebSocket messages
  // ==========================================================================

  telnyxWs.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.event) {

      case 'connected': {
        log('TELNYX', `Stream connected | protocol=${msg.protocol ?? 'unknown'}`);
        break;
      }

      case 'start': {
        // Telnyx Call Control top-level key: stream_id
        // Telnyx TeXML/Twilio: streamSid (camelCase) or stream_sid
        streamSid = msg.stream_id   ?? msg.stream_sid  ?? msg.streamSid
                 ?? msg.start?.stream_id ?? msg.start?.stream_sid ?? msg.start?.streamSid
                 ?? null;
        log('TELNYX', `Stream started | streamSid=${streamSid} | keys=${Object.keys(msg).join(',')}`);
        // Log full start event to inspect all fields (from, to, codec, etc.)
        log('TELNYX', `START payload completo:\n${JSON.stringify(msg, null, 2)}`);
        connectOpenAI();
        break;
      }

      case 'media': {
        // With both_tracks, Telnyx echoes outbound audio back to us — skip it
        if (msg.media?.track === 'outbound') break;

        const payload = msg.media?.payload;
        if (!payload) break;

        const ulawBuf = Buffer.from(payload, 'base64');
        audioStats.chunksFromTelnyx++;
        audioStats.bytesFromTelnyx += ulawBuf.length;

        // While OpenAI is connecting, buffer raw μ-law to avoid losing caller speech
        if (state === STATE.IDLE) {
          if (preopenBuf.length < PREOPENBUF_MAX) preopenBuf.push(ulawBuf);
          break;
        }

        // ── Early client VAD (250–320ms antes que server VAD) ───────────────
        // Detectamos energía de voz en el audio crudo antes de que OpenAI
        // procese el VAD del servidor, ganando ~150ms de ventaja para barge-in.
        const rms = computeRms(ulawBuf);
        const isVoice = rms > settings.getEarlyVadRms();

        if (isVoice) {
          _lastVoiceAt = Date.now();

          // Barge-in anticipado: si AI está hablando y detectamos voz del usuario
          if (state === STATE.AI_SPEAKING) {
            log('BARGE-IN',
              `Early VAD (RMS=${Math.round(rms)}) detectó voz → ` +
              `cancelando AI ~${BARGE_IN_LEAD_MS}ms antes del server VAD`
            );
            cancelFiller();
            cancelHold();
            silenceStartAt   = null;   // reset so next perceived_response_start is accurate
            utteranceStartAt = Date.now();
            sendToOpenAI({ type: 'response.cancel' });
            setState(STATE.USER_SPEAKING);
          }
        }

        // ── Forward μ-law directly to OpenAI (g711_ulaw format) ────────────
        if (openaiWs?.readyState === WebSocket.OPEN) {
          sendToOpenAI({
            type:  'input_audio_buffer.append',
            audio: ulawBuf.toString('base64'),
          });
          audioStats.chunksToOpenAI++;
        }
        break;
      }

      case 'stop': {
        log('TELNYX', 'Stream stopped by Telnyx');
        destroy();
        break;
      }
    }
  });

  // ==========================================================================
  // Timer helpers
  // ==========================================================================

  function cancelHold() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
  }

  function cancelFiller() {
    if (fillerTimer) { clearTimeout(fillerTimer); fillerTimer = null; }
  }

  // ==========================================================================
  // Logging
  // ==========================================================================

  function log(tag, msg, level = 'info') {
    const ts  = new Date().toISOString();
    const line = `[${ts}] [${tag}][${sessionId}] ${msg}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  // ==========================================================================
  // Cleanup
  // ==========================================================================

  function destroy() {
    clearWatchdog();
    cancelHold();
    cancelFiller();

    if (openaiWs) {
      if (openaiWs.readyState === WebSocket.OPEN) openaiWs.close(1000, 'call ended');
      openaiWs = null;
    }

    log('SESSION', `Destroyed | stats=${JSON.stringify(audioStats)}`);
  }

  // ==========================================================================
  // Public API
  // ==========================================================================

  return {
    startedAt,

    /** Estado actual del state machine */
    getState: () => state,

    /** ¿WebSocket OpenAI abierto? */
    isOpenAIConnected: () => openaiWs?.readyState === WebSocket.OPEN,

    /** Snapshot de estadísticas de audio */
    getAudioStats: () => ({ ...audioStats }),

    /** Última actividad de voz detectada por VAD cliente */
    getLastVoiceAt: () => _lastVoiceAt,

    /** Destruir sesión y cerrar conexiones */
    destroy,
  };
}

module.exports = { createCallSession };
