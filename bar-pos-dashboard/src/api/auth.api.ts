import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope } from '../types'

export type AuthUser = {
  id: number
  username: string
  role: string
  tenantId?: number
  tenantSlug?: string
  restaurantId?: number
  restaurantSlug?: string
}

export type RestaurantOption = {
  id: number
  name: string
  slug: string
}

export type LoginResult = { token: string; user: AuthUser }

export const authApi = {
  login: async (
    username: string,
    password: string,
    tenantSlug?: string | null,
    restaurantSlug?: string | null,
  ) => {
    const slug =
      tenantSlug?.trim() ||
      (import.meta.env.VITE_DEFAULT_TENANT_SLUG as string | undefined)?.trim() ||
      undefined
    const r = await api.post<ApiEnvelope<LoginResult>>('/api/auth/login', {
      username,
      password,
      ...(slug ? { tenantSlug: slug } : {}),
      ...(restaurantSlug?.trim() ? { restaurantSlug: restaurantSlug.trim() } : {}),
    })
    return unwrapEnvelope(r.data)
  },

  me: async () => {
    const r = await api.get<ApiEnvelope<AuthUser>>('/api/auth/me')
    return unwrapEnvelope(r.data)
  },

  /** Cambia de restaurante sin re-ingresar contraseña. Devuelve nuevo JWT. */
  switchRestaurant: async (restaurantSlug: string) => {
    const r = await api.post<ApiEnvelope<LoginResult>>('/api/auth/switch-restaurant', {
      restaurantSlug,
    })
    return unwrapEnvelope(r.data)
  },

  /** Lista los restaurantes activos de un tenant (sin autenticación). */
  getRestaurantsForTenant: async (tenantSlug: string): Promise<RestaurantOption[]> => {
    const r = await api.get<ApiEnvelope<RestaurantOption[]>>(
      `/api/admin/restaurants/public/${encodeURIComponent(tenantSlug)}`,
    )
    return unwrapEnvelope(r.data)
  },
}
