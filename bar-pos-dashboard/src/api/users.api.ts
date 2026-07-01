import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope, DashboardUser } from '../types'

export const usersApi = {
  list: () =>
    api
      .get<ApiEnvelope<DashboardUser[]>>('/api/admin/users')
      .then((r) => unwrapEnvelope(r.data)),

  create: (body: { username: string; password: string; role?: 'admin' | 'super' | 'cashier' }) =>
    api
      .post<ApiEnvelope<DashboardUser>>('/api/admin/users', body)
      .then((r) => unwrapEnvelope(r.data)),

  update: (id: number, body: { username?: string; role?: 'admin' | 'super' | 'cashier' }) =>
    api
      .put<ApiEnvelope<DashboardUser>>(`/api/admin/users/${id}`, body)
      .then((r) => unwrapEnvelope(r.data)),

  toggle: (id: number) =>
    api
      .patch<ApiEnvelope<DashboardUser>>(`/api/admin/users/${id}/toggle`)
      .then((r) => unwrapEnvelope(r.data)),

  resetPassword: (id: number, password: string) =>
    api
      .post<ApiEnvelope<{ updated: boolean }>>(`/api/admin/users/${id}/password`, {
        password,
      })
      .then((r) => unwrapEnvelope(r.data)),

  setPin: (id: number, pin: string) =>
    api
      .put<ApiEnvelope<{ pinSet: boolean }>>(`/api/admin/users/${id}/pin`, { pin })
      .then((r) => unwrapEnvelope(r.data)),

  delete: (id: number) =>
    api
      .delete<ApiEnvelope<{ deleted: boolean }>>(`/api/admin/users/${id}`)
      .then((r) => unwrapEnvelope(r.data)),
}
