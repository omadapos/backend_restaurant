import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope, Product } from '../types'

export const productsApi = {
  getAll: (categoryId?: number) => {
    const q = categoryId != null ? `?categoryId=${categoryId}` : ''
    return api
      .get<ApiEnvelope<Product[]>>(`/api/products${q}`)
      .then((r) => unwrapEnvelope(r.data))
  },

  getById: (id: number) =>
    api
      .get<ApiEnvelope<Product>>(`/api/products/${id}`)
      .then((r) => unwrapEnvelope(r.data)),

  create: (body: {
    categoryId: number
    name: string
    price: number
    imageUrl?: string | null
  }) =>
    api
      .post<ApiEnvelope<Product>>('/api/products', body)
      .then((r) => unwrapEnvelope(r.data)),

  update: (
    id: number,
    body: { name?: string; price?: number; categoryId?: number | null; imageUrl?: string | null },
  ) =>
    api
      .put<ApiEnvelope<Product>>(`/api/products/${id}`, body)
      .then((r) => unwrapEnvelope(r.data)),

  toggle: (id: number) =>
    api
      .patch<ApiEnvelope<Product>>(`/api/products/${id}/toggle`)
      .then((r) => unwrapEnvelope(r.data)),
}
