import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope, BarTable } from '../types'

export const tablesApi = {
  getAll: () =>
    api
      .get<ApiEnvelope<BarTable[]>>('/api/tables')
      .then((r) => unwrapEnvelope(r.data)),

  create: (body: { name: string; capacity: number }) =>
    api
      .post<ApiEnvelope<BarTable>>('/api/tables', body)
      .then((r) => unwrapEnvelope(r.data)),

  update: (id: number, body: { name: string; capacity: number }) =>
    api
      .put<ApiEnvelope<BarTable>>(`/api/tables/${id}`, body)
      .then((r) => unwrapEnvelope(r.data)),

  toggle: (id: number) =>
    api
      .patch<ApiEnvelope<BarTable>>(`/api/tables/${id}/toggle`)
      .then((r) => unwrapEnvelope(r.data)),

  delete: (id: number) =>
    api
      .delete<ApiEnvelope<{ deleted: boolean }>>(`/api/tables/${id}`)
      .then((r) => unwrapEnvelope(r.data)),
}
