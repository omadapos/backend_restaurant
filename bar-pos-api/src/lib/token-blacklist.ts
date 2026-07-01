// Map<jti, expiry en ms>
const blacklist = new Map<string, number>()

// Limpiar tokens expirados cada hora
setInterval(() => {
  const now = Date.now()
  for (const [jti, exp] of blacklist) {
    if (exp < now) blacklist.delete(jti)
  }
}, 60 * 60 * 1000)

export function blacklistToken(jti: string, expSeconds: number): void {
  blacklist.set(jti, expSeconds * 1000)
}

export function isBlacklisted(jti: string): boolean {
  const exp = blacklist.get(jti)
  if (exp === undefined) return false
  if (exp < Date.now()) { blacklist.delete(jti); return false }
  return true
}
