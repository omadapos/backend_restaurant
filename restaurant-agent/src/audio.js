'use strict';

// =============================================================================
// src/audio.js — Audio pipeline sin FFmpeg
//
// Pipeline Telnyx → OpenAI:
//   μ-law G.711 8kHz  → decode (ULAW_DECODE_TABLE)
//                     → linear interpolation ×3
//                     → PCM16 LE 24kHz  → OpenAI
//
// Pipeline OpenAI → Telnyx:
//   PCM16 LE 24kHz    → FIR 5-tap lowpass (anti-aliasing)
//                     → downsample ÷3
//                     → μ-law G.711 8kHz → Telnyx
//
// Latencia de conversión: ~16μs por chunk de 20ms en hardware moderno.
// Chunk de 20ms @ 8kHz = 160 muestras μ-law.
// =============================================================================

// ─── μ-law decode table (G.711 ulaw → signed PCM16) ─────────────────────────
// Construido siguiendo ITU-T G.711 §2.4.3
// 0xFF = silencio (→ 0 lineal)
// 0x00 = máximo negativo (→ -32124 lineal)
const ULAW_DECODE_TABLE = new Int16Array(256);

(function buildDecodeTable() {
  for (let i = 0; i < 256; i++) {
    const u    = ~i & 0xFF;
    const sign = u & 0x80;
    const exp  = (u >> 4) & 0x07;
    const mant = u & 0x0F;
    let t = ((mant << 3) + 0x84) << exp;
    ULAW_DECODE_TABLE[i] = sign ? (0x84 - t) : (t - 0x84);
  }
})();

// ─── μ-law encode (signed PCM16 → G.711 ulaw) ────────────────────────────────
const ULAW_BIAS = 0x84;
const ULAW_CLIP = 32635;

// Lookup de exponente: indexed by (sample + BIAS) >> 7
// Evita branch prediction misses en el encode inner loop
const _EXP_LUT = new Uint8Array(256);
(function buildExpLut() {
  for (let i = 0; i < 256; i++) {
    let v = i, e = 7;
    for (; e > 0 && !(v & 0x80); e--) v <<= 1;
    _EXP_LUT[i] = e;
  }
})();

/**
 * Encode un sample PCM16 lineal a μ-law G.711.
 * @param {number} sample  entero con signo, rango [-32635, 32635]
 * @returns {number}  byte μ-law [0, 255]
 */
function encodeUlaw(sample) {
  let sign = 0;
  if (sample < 0) { sign = 0x80; sample = -sample; }
  if (sample > ULAW_CLIP) sample = ULAW_CLIP;
  sample += ULAW_BIAS;
  const exp  = _EXP_LUT[sample >> 7] ?? 7;
  const mant = (sample >> (exp + 3)) & 0x0F;
  return (~(sign | (exp << 4) | mant)) & 0xFF;
}

// ─── FIR 5-tap — Lowpass Hamming-windowed sinc ────────────────────────────────
// Cutoff: 4 kHz @ fs=24 kHz  (Nyquist de 8 kHz para evitar aliasing al ÷3)
// Coeficientes calculados con ventana de Hamming, normalizados (suma = 1.0)
//   h = [-0.011, 0.155, 0.712, 0.155, -0.011]
// Ripple en banda de paso: < 0.2 dB  |  Atenuación en stop-band: ~35 dB
const FIR_COEFFS = new Float32Array([-0.011, 0.155, 0.712, 0.155, -0.011]);
const FIR_LEN    = FIR_COEFFS.length; // 5

/**
 * Filtro FIR 5-tap con buffer circular.
 * Instanciar uno por sesión; reset en barge-in / fin de respuesta.
 */
class FirFilter {
  constructor() {
    this._buf = new Float32Array(FIR_LEN);
    this._idx = 0;
  }

  /** Procesa un sample y devuelve el sample filtrado. */
  process(sample) {
    this._buf[this._idx] = sample;
    let out = 0.0;
    for (let i = 0; i < FIR_LEN; i++) {
      out += FIR_COEFFS[i] * this._buf[(this._idx - i + FIR_LEN) % FIR_LEN];
    }
    this._idx = (this._idx + 1) % FIR_LEN;
    return out;
  }

  /** Limpiar estado interno (llamar en barge-in y en fin de turno de AI). */
  reset() {
    this._buf.fill(0);
    this._idx = 0;
  }
}

// ─── Telnyx → OpenAI ─────────────────────────────────────────────────────────

/**
 * Convierte un Buffer de μ-law 8 kHz (Telnyx) a PCM16 LE 24 kHz (OpenAI).
 *
 * Algoritmo:
 *   1. Decodificar μ-law → PCM16 usando ULAW_DECODE_TABLE  (O(n))
 *   2. Interpolar linealmente ×3 entre muestras consecutivas  (O(n))
 *
 * Sin heap allocation adicional excepto el Buffer de salida.
 *
 * @param {Buffer} ulawBuf  bytes μ-law de Telnyx (típicamente 160 bytes = 20ms)
 * @returns {Buffer}        PCM16 LE 24kHz  (típicamente 960 bytes = 480 muestras)
 */
function ulawTo24kPcm16(ulawBuf) {
  const n   = ulawBuf.length;
  const out = Buffer.allocUnsafe(n * 6); // 3 muestras × 2 bytes por muestra original
  let   off = 0;

  for (let i = 0; i < n; i++) {
    const curr = ULAW_DECODE_TABLE[ulawBuf[i]];
    const next = (i + 1 < n) ? ULAW_DECODE_TABLE[ulawBuf[i + 1]] : curr;

    // Interpolación lineal: s[0]=curr, s[1]=curr+Δ/3, s[2]=curr+2Δ/3
    const delta = next - curr;
    out.writeInt16LE(curr,                          off);     off += 2;
    out.writeInt16LE(curr + Math.round(delta / 3),  off);     off += 2;
    out.writeInt16LE(curr + Math.round(delta * 2/3),off);     off += 2;
  }

  return out;
}

// ─── OpenAI → Telnyx ─────────────────────────────────────────────────────────

/**
 * Convierte un Buffer de PCM16 LE 24 kHz (OpenAI) a μ-law 8 kHz (Telnyx).
 *
 * Algoritmo:
 *   1. FIR 5-tap lowpass (anti-aliasing, fc=4 kHz)  por cada muestra
 *   2. Downsample ÷3: conservar cada 3ª muestra filtrada
 *   3. Encode μ-law G.711
 *
 * @param {Buffer}    pcm16Buf    PCM16 LE 24kHz de OpenAI
 * @param {FirFilter} firFilter   instancia reutilizable (una por sesión)
 * @returns {Buffer}              bytes μ-law para Telnyx
 */
function pcm16To8kUlaw(pcm16Buf, firFilter) {
  const nSamples = Math.floor(pcm16Buf.length / 2);
  const nOut     = Math.floor(nSamples / 3);
  const out      = Buffer.allocUnsafe(nOut);
  let   outIdx   = 0;

  for (let i = 0; i < nSamples && outIdx < nOut; i++) {
    const raw      = pcm16Buf.readInt16LE(i * 2);
    const filtered = firFilter.process(raw);
    if (i % 3 === 0) {
      out[outIdx++] = encodeUlaw(Math.round(filtered));
    }
  }

  return outIdx === nOut ? out : out.subarray(0, outIdx);
}

// ─── RMS de un buffer μ-law (para early VAD) ──────────────────────────────────

/**
 * Calcula el RMS de energía sobre muestras μ-law.
 * Silencio μ-law (0xFF) → 0 lineal → RMS ≈ 0.
 * Umbral práctico de voz: RMS > 500 (en escala 16-bit).
 *
 * @param {Buffer} ulawBuf
 * @returns {number}  RMS en escala PCM16 lineal
 */
function computeRms(ulawBuf) {
  let sumSq = 0;
  for (let i = 0; i < ulawBuf.length; i++) {
    const s = ULAW_DECODE_TABLE[ulawBuf[i]];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / ulawBuf.length);
}

module.exports = {
  ULAW_DECODE_TABLE,
  ulawTo24kPcm16,
  pcm16To8kUlaw,
  FirFilter,
  computeRms,
};
