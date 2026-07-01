import axios from 'axios'
import type { ApiEnvelope } from '../types'

export function getErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as ApiEnvelope<unknown> | undefined
    if (data && typeof data === 'object' && 'error' in data && data.error) {
      return String(data.error)
    }
    return err.message || 'Error de red'
  }
  if (err instanceof Error) return err.message
  return String(err)
}
