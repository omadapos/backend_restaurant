import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope, WaiterRow } from '../types'

type PaginatedBody = {
  success: boolean
  data?: WaiterRow[]
  total?: number
  limit?: number
  offset?: number
  error?: string
}

function unwrapPaginated(body: PaginatedBody): { items: WaiterRow[]; total: number } {
  if (!body.success || body.data === undefined) {
    throw new Error(body.error || 'Error del servidor')
  }
  return { items: body.data, total: body.total ?? body.data.length }
}

export const waitersApi = {
  list: async (opts?: { limit?: number; offset?: number }) => {
    const r = await api.get<PaginatedBody>('/api/waiters', {
      params: {
        limit: opts?.limit ?? 200,
        offset: opts?.offset ?? 0,
      },
    })
    return unwrapPaginated(r.data)
  },

  getById: (id: number) =>
    api
      .get<ApiEnvelope<WaiterRow>>(`/api/waiters/${id}`)
      .then((r) => unwrapEnvelope(r.data)),

  create: (body: { name: string; code: string; pin: string }) =>
    api
      .post<ApiEnvelope<WaiterRow>>('/api/waiters', body)
      .then((r) => unwrapEnvelope(r.data)),

  update: (id: number, body: { name?: string; code?: string }) =>
    api
      .put<ApiEnvelope<WaiterRow>>(`/api/waiters/${id}`, body)
      .then((r) => unwrapEnvelope(r.data)),

  toggle: (id: number) =>
    api
      .patch<ApiEnvelope<WaiterRow>>(`/api/waiters/${id}/toggle`)
      .then((r) => unwrapEnvelope(r.data)),

  resetPin: (id: number, pin: string) =>
    api
      .post<ApiEnvelope<{ updated: boolean }>>(`/api/waiters/${id}/reset-pin`, { pin })
      .then((r) => unwrapEnvelope(r.data)),
}
