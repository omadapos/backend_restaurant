import bcrypt from 'bcryptjs'
import argon2 from 'argon2'
import { createHash, randomUUID } from 'node:crypto'
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { db } from '../../db/index.js'
import {
  loginAttempts,
  posTerminals,
  restaurants,
  sessions,
  tenants,
  users,
  waiters,
} from '../../db/schema.js'
import {
  DEFAULT_TENANT_SLUG,
  normalizeTenantSlugInput,
  normalizeRestaurantSlugInput,
} from '../../lib/tenant.js'
import { checkLocked, recordFailure, recordSuccess } from '../../lib/pin-attempts.js'

const ACCESS_TTL = '15m'
const REFRESH_TTL = '30d'
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000

// sha-256 es apropiado para tokens aleatorios (no para contraseñas)
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

// Detecta si el hash es bcrypt ($2a$/$2b$) o argon2 ($argon2id$)
async function verifyHash(plain: string, hash: string): Promise<boolean> {
  if (hash.startsWith('$2')) return bcrypt.compare(plain, hash)
  return argon2.verify(hash, plain)
}

let appRef: FastifyInstance | null = null

export function setFastifyAuth(app: FastifyInstance) {
  appRef = app
}

async function resolveTenantId(tenantSlug: string | undefined): Promise<number | null> {
  const slug = normalizeTenantSlugInput(tenantSlug)
  const [t] = await db
    .select()
    .from(tenants)
    .where(and(sql`lower(${tenants.slug}) = ${slug}`, eq(tenants.active, true)))
    .limit(1)
  return t?.id ?? null
}

async function resolveRestaurantId(
  tenantId: number,
  restaurantSlug: string | undefined | null,
): Promise<{ id: number; slug: string; currency: string } | null> {
  const slug = normalizeRestaurantSlugInput(restaurantSlug)
  const [r] = await db
    .select({ id: restaurants.id, slug: restaurants.slug, currency: restaurants.currency })
    .from(restaurants)
    .where(
      and(
        eq(restaurants.tenantId, tenantId),
        eq(restaurants.active, true),
        ...(slug ? [sql`lower(${restaurants.slug}) = ${slug}`] : []),
      ),
    )
    .orderBy(asc(restaurants.id))
    .limit(1)
  return r ?? null
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

type AuthSubject = {
  id: number
  username: string
  role: string
  kind: 'user' | 'waiter'
}

export type AuthResult = {
  accessToken: string
  refreshToken: string
  /** @deprecated Alias de accessToken para compatibilidad con clientes existentes */
  token: string
  user: {
    id: number
    username: string
    email: string
    name: string
    role: string
    tenantId: number
    tenantSlug: string
    restaurantId: number
    restaurantSlug: string
    currency: string
  }
  membership: {
    id: string
    tenantId: string
    branchId: string
    role: string
  }
}

export type RefreshResult = {
  accessToken: string
  refreshToken: string
  token: string
}

// ---------------------------------------------------------------------------
// Helper de creación de sesión + tokens
// ---------------------------------------------------------------------------

async function issueTokens(
  subject: AuthSubject,
  tenantId: number,
  tenantSlug: string,
  restaurant: { id: number; slug: string; currency: string },
  device: string,
  ip?: string | null,
  ua?: string | null,
): Promise<AuthResult> {
  if (!appRef) throw new Error('Auth no inicializado')

  const sessionId = randomUUID()

  // El refresh token lleva solo sub + sid; cast necesario porque el tipo de payload
  // en @fastify/jwt está definido para el access token (que incluye id, username, role).
  const refreshToken = (appRef.jwt.sign as Function)(
    { sub: subject.id.toString(), sid: sessionId },
    { expiresIn: REFRESH_TTL },
  ) as string

  await db.insert(sessions).values({
    id: sessionId,
    userId: subject.kind === 'user' ? subject.id : null,
    waiterId: subject.kind === 'waiter' ? subject.id : null,
    restaurantId: restaurant.id,
    refreshTokenHash: hashToken(refreshToken),
    device,
    ipAddress: ip ?? null,
    userAgent: ua ?? null,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  })

  const accessToken = appRef.jwt.sign(
    {
      // canónicos
      sub: subject.id.toString(),
      tid: tenantId.toString(),
      bid: restaurant.id.toString(),
      mid: sessionId,
      role: subject.role,
      email: subject.username,
      // backward compat
      id: subject.id,
      username: subject.username,
      tenantId,
      tenantSlug,
      restaurantId: restaurant.id,
      restaurantSlug: restaurant.slug,
      currency: restaurant.currency,
      jti: randomUUID(),
    },
    { expiresIn: ACCESS_TTL },
  )

  return {
    accessToken,
    refreshToken,
    token: accessToken,
    user: {
      id: subject.id,
      username: subject.username,
      email: subject.username,
      name: subject.username,
      role: subject.role,
      tenantId,
      tenantSlug,
      restaurantId: restaurant.id,
      restaurantSlug: restaurant.slug,
      currency: restaurant.currency,
    },
    membership: {
      id: sessionId,
      tenantId: tenantId.toString(),
      branchId: restaurant.id.toString(),
      role: subject.role,
    },
  }
}

// ---------------------------------------------------------------------------
// authService
// ---------------------------------------------------------------------------

export const authService = {
  async login(
    username: string,
    password: string,
    tenantSlug?: string | null,
    restaurantSlug?: string | null,
    ip?: string | null,
    ua?: string | null,
  ): Promise<AuthResult | null> {
    const tenantId = await resolveTenantId(tenantSlug ?? undefined)
    if (tenantId == null) return null

    const userNameNorm = String(username).trim().toLowerCase()
    const [user] = await db
      .select()
      .from(users)
      .where(
        and(eq(users.tenantId, tenantId), sql`lower(${users.username}) = ${userNameNorm}`),
      )
      .limit(1)

    const valid = user ? await verifyHash(password, user.passwordHash) : false

    // Auditoría
    await db.insert(loginAttempts).values({
      identifier: userNameNorm,
      ipAddress: ip ?? null,
      success: valid && !!user?.active,
      reason: !user
        ? 'user_not_found'
        : !valid
          ? 'wrong_password'
          : !user.active
            ? 'user_inactive'
            : 'ok',
    }).catch(() => {/* no bloquear login si falla el log */})

    if (!user || !user.active || !valid) return null

    const [trow] = await db
      .select({ slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1)
    const tSlug = trow?.slug ?? DEFAULT_TENANT_SLUG

    const restaurant = await resolveRestaurantId(tenantId, restaurantSlug)
    if (restaurant == null) return null

    return issueTokens(
      { id: user.id, username: user.username, role: user.role ?? 'admin', kind: 'user' },
      tenantId,
      tSlug,
      restaurant,
      'web',
      ip,
      ua,
    )
  },

  async switchRestaurant(
    userId: number,
    tenantId: number,
    role: string,
    username: string,
    restaurantSlug: string | null,
    ip?: string | null,
    ua?: string | null,
  ): Promise<AuthResult | null> {
    const restaurant = await resolveRestaurantId(tenantId, restaurantSlug)
    if (restaurant == null) return null

    const [trow] = await db
      .select({ slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1)
    const tSlug = trow?.slug ?? DEFAULT_TENANT_SLUG

    return issueTokens(
      { id: userId, username, role, kind: 'user' },
      tenantId,
      tSlug,
      restaurant,
      'web',
      ip,
      ua,
    )
  },

  async loginWaiterPin(
    pin: string,
    tenantSlug?: string | null,
    restaurantSlug?: string | null,
    appKey?: string | null,
    clientKey = 'unknown',
    ip?: string | null,
    ua?: string | null,
  ): Promise<AuthResult | { error: 'locked'; waitSeconds: number } | null> {
    const lockCheck = checkLocked(clientKey)
    if (lockCheck.locked) {
      return { error: 'locked' as const, waitSeconds: lockCheck.waitSeconds }
    }

    let tenantId: number | null
    let restaurant: { id: number; slug: string; currency: string } | null

    if (appKey?.trim()) {
      const [terminal] = await db
        .select()
        .from(posTerminals)
        .where(and(eq(posTerminals.appKey, appKey.trim()), eq(posTerminals.active, true)))
        .limit(1)
      if (!terminal) return null

      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, terminal.restaurantId))
        .limit(1)
      if (!rest) return null

      const [tenant] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.id, rest.tenantId))
        .limit(1)
      if (!tenant) return null

      tenantId = tenant.id
      restaurant = { id: rest.id, slug: rest.slug, currency: rest.currency }
    } else {
      tenantId = await resolveTenantId(tenantSlug ?? undefined)
      if (tenantId == null) return null
      restaurant = await resolveRestaurantId(tenantId, restaurantSlug)
      if (restaurant == null) return null
    }

    const ADMIN_PIN_ROLES = new Set(['admin', 'owner', 'manager', 'super'])

    // Waiters primero
    const activeWaiters = await db
      .select()
      .from(waiters)
      .where(and(eq(waiters.restaurantId, restaurant.id), eq(waiters.active, true)))

    for (const w of activeWaiters) {
      const match = await verifyHash(pin, w.pinHash)
      if (!match) continue

      const [trow] = await db
        .select({ slug: tenants.slug })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1)
      const tSlug = trow?.slug ?? DEFAULT_TENANT_SLUG

      await db.insert(loginAttempts).values({
        identifier: `pin:waiter:${w.id}`,
        ipAddress: ip ?? null,
        success: true,
        reason: 'ok',
      }).catch(() => {})

      recordSuccess(clientKey)
      return issueTokens(
        { id: w.id, username: w.name, role: 'waiter', kind: 'waiter' },
        tenantId,
        tSlug,
        restaurant,
        'electron-pos',
        ip,
        ua,
      )
    }

    // Luego usuarios administrativos con pinHash configurado
    const usersWithPin = await db
      .select()
      .from(users)
      .where(and(eq(users.tenantId, tenantId), eq(users.active, true), isNotNull(users.pinHash)))

    for (const u of usersWithPin) {
      if (!u.pinHash || !ADMIN_PIN_ROLES.has(u.role ?? '')) continue
      const match = await verifyHash(pin, u.pinHash)
      if (!match) continue

      const [trow] = await db
        .select({ slug: tenants.slug })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1)
      const tSlug = trow?.slug ?? DEFAULT_TENANT_SLUG

      await db.insert(loginAttempts).values({
        identifier: `pin:user:${u.id}`,
        ipAddress: ip ?? null,
        success: true,
        reason: 'ok',
      }).catch(() => {})

      recordSuccess(clientKey)
      return issueTokens(
        { id: u.id, username: u.username, role: u.role ?? 'admin', kind: 'user' },
        tenantId,
        tSlug,
        restaurant,
        'electron-pos',
        ip,
        ua,
      )
    }

    await db.insert(loginAttempts).values({
      identifier: `pin:restaurant:${restaurant.id}`,
      ipAddress: ip ?? null,
      success: false,
      reason: 'invalid_pin',
    }).catch(() => {})

    recordFailure(clientKey)
    return null
  },

  // -------------------------------------------------------------------------
  // Refresh token rotativo
  // -------------------------------------------------------------------------

  async refresh(refreshTokenRaw: string): Promise<RefreshResult | null> {
    if (!appRef) throw new Error('Auth no inicializado')

    // 1. Verificar firma del JWT
    let claims: { sub: string; sid: string }
    try {
      claims = appRef.jwt.verify<{ sub: string; sid: string }>(refreshTokenRaw)
    } catch (e) {
      console.error('[refresh] jwt.verify error:', (e as Error).message)
      return null
    }
    if (!claims.sub || !claims.sid) { console.error('[refresh] missing sub/sid', claims); return null }

    // 2. Buscar sesión
    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, claims.sid))
      .limit(1)

    if (!session) { console.error('[refresh] session not found:', claims.sid); return null }
    if (session.revokedAt) { console.error('[refresh] session revoked'); return null }
    if (session.expiresAt < new Date()) { console.error('[refresh] session expired'); return null }

    // 3. Verificar hash del token
    if (hashToken(refreshTokenRaw) !== session.refreshTokenHash) {
      console.error('[refresh] hash mismatch — possible token reuse')
      // Token reuse detectado — revocar TODAS las sesiones del sujeto
      if (session.userId) {
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(sessions.userId, session.userId), eq(sessions.revokedAt, null as any)))
      }
      if (session.waiterId) {
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(sessions.waiterId, session.waiterId), eq(sessions.revokedAt, null as any)))
      }
      return null
    }

    // 4. Cargar datos del sujeto para re-emitir el access token
    let subject: AuthSubject | null = null
    let tenantId: number | null = null
    let tenantSlug = DEFAULT_TENANT_SLUG

    if (session.userId) {
      const [user] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, session.userId), eq(users.active, true)))
        .limit(1)
      if (!user) return null
      subject = { id: user.id, username: user.username, role: user.role ?? 'admin', kind: 'user' }
      tenantId = user.tenantId
    } else if (session.waiterId) {
      const [waiter] = await db
        .select()
        .from(waiters)
        .where(and(eq(waiters.id, session.waiterId), eq(waiters.active, true)))
        .limit(1)
      if (!waiter) return null
      subject = { id: waiter.id, username: waiter.name, role: 'waiter', kind: 'waiter' }
      const [rest] = await db
        .select({ tenantId: restaurants.tenantId })
        .from(restaurants)
        .where(eq(restaurants.id, session.restaurantId))
        .limit(1)
      tenantId = rest?.tenantId ?? null
    }

    if (!subject || !tenantId) return null

    const [trow] = await db
      .select({ slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1)
    tenantSlug = trow?.slug ?? DEFAULT_TENANT_SLUG

    const [restaurant] = await db
      .select({ id: restaurants.id, slug: restaurants.slug, currency: restaurants.currency })
      .from(restaurants)
      .where(eq(restaurants.id, session.restaurantId))
      .limit(1)
    if (!restaurant) return null

    // 5. Rotar: nuevo refresh token con el mismo sid
    const newRefreshToken = (appRef.jwt.sign as Function)(
      { sub: subject.id.toString(), sid: session.id },
      { expiresIn: REFRESH_TTL },
    ) as string

    await db
      .update(sessions)
      .set({ refreshTokenHash: hashToken(newRefreshToken), lastUsedAt: new Date() })
      .where(eq(sessions.id, session.id))

    // 6. Nuevo access token
    const accessToken = appRef.jwt.sign(
      {
        sub: subject.id.toString(),
        tid: tenantId.toString(),
        bid: restaurant.id.toString(),
        mid: session.id,
        role: subject.role,
        email: subject.username,
        id: subject.id,
        username: subject.username,
        tenantId,
        tenantSlug,
        restaurantId: restaurant.id,
        restaurantSlug: restaurant.slug,
        currency: restaurant.currency,
        jti: randomUUID(),
      },
      { expiresIn: ACCESS_TTL },
    )

    return { accessToken, refreshToken: newRefreshToken, token: accessToken }
  },

  // -------------------------------------------------------------------------
  // Logout
  // -------------------------------------------------------------------------

  async revokeSession(sessionId: string | undefined): Promise<void> {
    if (!sessionId) return
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), eq(sessions.revokedAt, null as any)))
  },
}
