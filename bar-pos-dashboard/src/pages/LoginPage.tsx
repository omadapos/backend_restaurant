import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, Loader2 } from 'lucide-react'
import axios from 'axios'
import { useAuth } from '../context/AuthContext'
import { authApi, type RestaurantOption } from '../api/auth.api'
import { getErrorMessage } from '../lib/errors'
import { normalizePasswordForLogin } from '../lib/loginPassword'

export function LoginPage() {
  const { user, isLoading, login } = useAuth()
  const navigate = useNavigate()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [tenantSlug, setTenantSlug] = useState('')
  const [restaurantSlug, setRestaurantSlug] = useState('')
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([])
  const [loadingRestaurants, setLoadingRestaurants] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const lastFetchedSlug = useRef('')

  useEffect(() => {
    if (!isLoading && user) navigate('/', { replace: true })
  }, [user, isLoading, navigate])

  const fetchRestaurants = useCallback(async (slug: string) => {
    const normalized = slug.trim()
    if (!normalized || normalized === lastFetchedSlug.current) return
    lastFetchedSlug.current = normalized
    setLoadingRestaurants(true)
    setRestaurants([])
    setRestaurantSlug('')
    try {
      const list = await authApi.getRestaurantsForTenant(normalized)
      setRestaurants(list)
      if (list.length === 1) setRestaurantSlug(list[0].slug)
    } catch {
      setRestaurants([])
    } finally {
      setLoadingRestaurants(false)
    }
  }, [])

  /** Sin depender solo de onBlur: muchos usuarios envían el formulario sin disparar blur. */
  useEffect(() => {
    const raw = tenantSlug.trim()
    if (!raw) {
      lastFetchedSlug.current = ''
      setRestaurants([])
      setRestaurantSlug('')
      return
    }
    const t = window.setTimeout(() => {
      lastFetchedSlug.current = ''
      void fetchRestaurants(raw)
    }, 400)
    return () => window.clearTimeout(t)
  }, [tenantSlug, fetchRestaurants])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (restaurants.length > 1 && !restaurantSlug.trim()) {
      setError('Selecciona un restaurante / local de la lista.')
      return
    }
    setSubmitting(true)
    try {
      const pwd = normalizePasswordForLogin(password)
      await login(
        username.trim(),
        pwd,
        tenantSlug.trim() || undefined,
        restaurantSlug.trim() || undefined,
      )
      navigate('/', { replace: true })
    } catch (err) {
      let msg = getErrorMessage(err)
      if (
        axios.isAxiosError(err) &&
        err.response?.status === 401 &&
        typeof msg === 'string' &&
        msg.includes('incorrectos')
      ) {
        msg +=
          ' Revisa que la clave sea la actual (tras actualizar el servidor: ya no es admin123 ni la antigua de nfarrados). Si indicaste Empresa, el slug debe ser correcto (p. ej. nando-guzman).'
      }
      setError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0f172a]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-400 border-t-transparent" />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#0f172a] px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-3xl shadow-lg backdrop-blur-sm">
            🍹
          </div>
          <h1 className="text-2xl font-bold text-white">Bar POS Admin</h1>
          <p className="mt-1 text-sm text-slate-400">Inicia sesión para continuar</p>
          <p className="mt-2 max-w-sm px-1 text-center text-[11px] leading-snug text-slate-500 break-all">
            Conectado a: {import.meta.env.VITE_API_URL || 'http://localhost:3001'}
          </p>
        </div>

        {/* Card */}
        <div className="rounded-2xl bg-white p-8 shadow-modal">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="username" className="label">Usuario</label>
              <input
                id="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input"
                disabled={submitting}
                placeholder="tu_usuario"
              />
            </div>

            <div>
              <label htmlFor="password" className="label">Contraseña</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
                disabled={submitting}
                placeholder="••••••••"
              />
            </div>

            <div>
              <label htmlFor="tenantSlug" className="label">
                Empresa{' '}
                <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                id="tenantSlug"
                placeholder="nando-guzman (opcional)"
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                onBlur={() => {
                  lastFetchedSlug.current = ''
                  void fetchRestaurants(tenantSlug)
                }}
                className="input"
                disabled={submitting}
              />
            </div>

            {(loadingRestaurants || restaurants.length > 0) && (
              <div>
                <label htmlFor="restaurantSlug" className="label">Restaurante / local</label>
                {loadingRestaurants ? (
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
                    Cargando restaurantes…
                  </div>
                ) : restaurants.length === 1 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="text-sm font-medium text-emerald-700">{restaurants[0].name}</span>
                    <span className="ml-auto text-xs text-emerald-500">seleccionado</span>
                  </div>
                ) : (
                  <div className="relative">
                    <select
                      id="restaurantSlug"
                      value={restaurantSlug}
                      onChange={(e) => setRestaurantSlug(e.target.value)}
                      className="input appearance-none pr-8"
                      disabled={submitting}
                    >
                      <option value="">— Selecciona un restaurante —</option>
                      {restaurants.map((r) => (
                        <option key={r.slug} value={r.slug}>{r.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700 ring-1 ring-inset ring-red-200">
                <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full py-2.5 text-base"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Entrando…
                </>
              ) : (
                'Iniciar sesión'
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
