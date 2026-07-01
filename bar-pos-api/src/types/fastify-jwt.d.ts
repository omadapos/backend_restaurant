import '@fastify/jwt'

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: {
      // --------------- claims canónicos Helioystems ---------------
      sub?: string        // users.id o waiters.id (string)
      tid?: string        // tenants.id (string)
      bid?: string        // restaurants.id (string) — null = tenant-wide
      mid?: string        // sessions.id (UUID)
      email?: string      // identificador de display (username por ahora)
      // --------------- refresh token ---------------
      sid?: string        // sessions.id (solo en refresh token)
      // --------------- backward compat ---------------
      id: number
      username: string
      role: string
      tenantId?: number
      tenantSlug?: string
      restaurantId?: number
      restaurantSlug?: string
      currency?: string
      jti?: string
    }
    user: {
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
  }
}
