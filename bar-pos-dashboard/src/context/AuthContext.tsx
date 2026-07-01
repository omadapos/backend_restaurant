import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { authApi, type AuthUser } from '../api/auth.api'

const TOKEN_KEY = 'bar_token'
const USER_KEY = 'bar_user'

type AuthContextType = {
  user: AuthUser | null
  isLoading: boolean
  login: (
    username: string,
    password: string,
    tenantSlug?: string | null,
    restaurantSlug?: string | null,
  ) => Promise<void>
  switchRestaurant: (restaurantSlug: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const token = localStorage.getItem(TOKEN_KEY)
      if (!token) {
        if (!cancelled) setIsLoading(false)
        return
      }
      try {
        const me = await authApi.me()
        if (!cancelled) {
          setUser(me)
          localStorage.setItem(USER_KEY, JSON.stringify(me))
        }
      } catch {
        localStorage.removeItem(TOKEN_KEY)
        localStorage.removeItem(USER_KEY)
        if (!cancelled) setUser(null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(
    async (
      username: string,
      password: string,
      tenantSlug?: string | null,
      restaurantSlug?: string | null,
    ) => {
      const result = await authApi.login(username, password, tenantSlug, restaurantSlug)
      localStorage.setItem(TOKEN_KEY, result.token)
      localStorage.setItem(USER_KEY, JSON.stringify(result.user))
      setUser(result.user)
    },
    [],
  )

  const switchRestaurant = useCallback(async (restaurantSlug: string) => {
    const result = await authApi.switchRestaurant(restaurantSlug)
    localStorage.setItem(TOKEN_KEY, result.token)
    localStorage.setItem(USER_KEY, JSON.stringify(result.user))
    setUser(result.user)
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    setUser(null)
    window.location.href = '/login'
  }, [])

  return (
    <AuthContext.Provider value={{ user, isLoading, login, switchRestaurant, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
