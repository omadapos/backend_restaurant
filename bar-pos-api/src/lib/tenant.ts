import type { FastifyRequest } from 'fastify'

export const DEFAULT_TENANT_SLUG = 'nando-guzman'

/**
 * Acepta variantes con espacios, guiones o sin ellos (ej. "La Casona", "Nando Guzman").
 */
export function normalizeTenantSlugInput(
  raw: string | undefined | null,
): string {
  if (raw == null || String(raw).trim() === '') return DEFAULT_TENANT_SLUG
  let s = String(raw)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
  s = s.replace(/_/g, '-').replace(/\s+/g, '-').replace(/·/g, '-')
  s = s.replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (s === 'lacasona') return 'la-casona'
  if (s === 'nandoguzman') return 'nando-guzman'
  if (s === 'giovannytabares') return 'giovanny-tabares'
  return s || DEFAULT_TENANT_SLUG
}

export function normalizeRestaurantSlugInput(
  raw: string | undefined | null,
): string | null {
  if (raw == null || String(raw).trim() === '') return null
  let s = String(raw)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
  s = s.replace(/_/g, '-').replace(/\s+/g, '-').replace(/·/g, '-')
  s = s.replace(/-+/g, '-').replace(/^-|-$/g, '')
  return s || null
}

export type JwtUserPayload = {
  // canónicos
  sub?: string
  tid?: string
  bid?: string
  mid?: string
  email?: string
  sid?: string
  // backward compat
  id: number
  username: string
  role: string
  tenantId?: number
  tenantSlug?: string
  restaurantId?: number
  restaurantSlug?: string
  currency?: string
  jti?: string
  exp?: number
}

export function currencyFromRequest(req: FastifyRequest): string {
  const u = req.user as JwtUserPayload | undefined
  return u?.currency ?? process.env.CURRENCY_CODE ?? 'COP'
}

/** Tokens antiguos sin tenant → id 1 (primer tenant en BD tras seed estándar). */
export function tenantIdFromRequest(req: FastifyRequest): number {
  const u = req.user as JwtUserPayload | undefined
  if (u?.tenantId != null && Number.isFinite(u.tenantId)) {
    return Math.trunc(u.tenantId)
  }
  return 1
}

export function restaurantIdFromRequest(req: FastifyRequest): number {
  const u = req.user as JwtUserPayload | undefined
  if (u?.restaurantId != null && Number.isFinite(u.restaurantId)) {
    return Math.trunc(u.restaurantId)
  }
  // Token sin restaurantId: lanza para evitar mezclar datos entre restaurantes.
  // Todos los tokens emitidos desde auth.service incluyen restaurantId.
  throw new Error('JWT sin restaurantId — token inválido o generado antes de la migración multi-restaurante')
}
