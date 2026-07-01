type AttemptState = { count: number; lockedUntil: number | null }

const store = new Map<string, AttemptState>()

// Limpiar entradas expiradas cada 10 minutos
setInterval(() => {
  const now = Date.now()
  for (const [key, s] of store) {
    if (!s.lockedUntil || s.lockedUntil < now) store.delete(key)
  }
}, 10 * 60 * 1000)

export function checkLocked(key: string): { locked: boolean; waitSeconds: number } {
  const s = store.get(key)
  if (!s?.lockedUntil) return { locked: false, waitSeconds: 0 }
  const remaining = s.lockedUntil - Date.now()
  if (remaining <= 0) { store.delete(key); return { locked: false, waitSeconds: 0 } }
  return { locked: true, waitSeconds: Math.ceil(remaining / 1000) }
}

export function recordFailure(key: string): void {
  const now = Date.now()
  const s = store.get(key) ?? { count: 0, lockedUntil: null }
  // Si ya está bloqueado no cambia el contador
  if (s.lockedUntil && s.lockedUntil > now) return
  s.count++
  // 3 fallos → 5 min, 5+ fallos → 30 min
  if (s.count >= 5) s.lockedUntil = now + 30 * 60 * 1000
  else if (s.count >= 3) s.lockedUntil = now + 5 * 60 * 1000
  store.set(key, s)
}

export function recordSuccess(key: string): void {
  store.delete(key)
}
