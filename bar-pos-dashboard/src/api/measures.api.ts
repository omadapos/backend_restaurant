import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope, Measure } from '../types'

export const measuresApi = {
  getByProduct: (productId: number) =>
    api
      .get<ApiEnvelope<Measure[]>>(`/api/measures/${productId}`)
      .then((r) => unwrapEnvelope(r.data)),

  create: (body: {
    productId: number
    measureName: string
    price: number
    sortOrder?: number
  }) =>
    api
      .post<ApiEnvelope<Measure>>('/api/measures', body)
      .then((r) => unwrapEnvelope(r.data)),

  update: (
    id: number,
    body: { measureName?: string; price?: number; sortOrder?: number },
  ) =>
    api
      .put<ApiEnvelope<Measure>>(`/api/measures/${id}`, body)
      .then((r) => unwrapEnvelope(r.data)),

  delete: (id: number) =>
    api
      .delete<ApiEnvelope<{ deleted: boolean }>>(`/api/measures/${id}`)
      .then((r) => unwrapEnvelope(r.data)),
}
