import axios from 'axios'
import toast from 'react-hot-toast'
import type { ApiEnvelope } from '../types'

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3001',
  timeout: 8000,
  headers: { 'Content-Type': 'application/json' },
})

const TOKEN_KEY = 'bar_token'

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    console.error('API Error:', err.response?.data || err.message)

    const status = err.response?.status as number | undefined
    const url = String(err.config?.url ?? '')

    if (status === 401) {
      const isLogin = url.includes('/api/auth/login')
      if (!isLogin) {
        localStorage.removeItem(TOKEN_KEY)
        localStorage.removeItem('bar_user')
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login'
        }
      }
      return Promise.reject(err)
    }

    if (status && status !== 401) {
      const data = err.response?.data as { error?: string } | undefined
      const msg =
        data?.error || 'Error de conexión con el servidor'
      toast.error(msg)
    } else if (!err.response) {
      toast.error('No se pudo conectar con el servidor')
    }

    return Promise.reject(err)
  },
)

export function unwrapEnvelope<T>(body: ApiEnvelope<T>): T {
  if (!body.success || body.data === undefined) {
    throw new Error(body.error || 'Error desconocido del servidor')
  }
  return body.data
}
