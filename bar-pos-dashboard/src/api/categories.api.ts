import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope, Category, PrintStation } from '../types'

export type CategoryCreateInput = {
  name: string
  color?: string
  icon?: string
  sortOrder?: number
  isBottleCategory?: boolean
  printStation?: PrintStation
}

export const categoriesApi = {
  getAll: () =>
    api
      .get<ApiEnvelope<Category[]>>('/api/categories')
      .then((r) => unwrapEnvelope(r.data)),

  create: (body: CategoryCreateInput) =>
    api
      .post<ApiEnvelope<Category>>('/api/categories', body)
      .then((r) => unwrapEnvelope(r.data)),

  update: (id: number, body: Partial<CategoryCreateInput>) =>
    api
      .put<ApiEnvelope<Category>>(`/api/categories/${id}`, body)
      .then((r) => unwrapEnvelope(r.data)),

  toggle: (id: number) =>
    api
      .patch<ApiEnvelope<Category>>(`/api/categories/${id}/toggle`)
      .then((r) => unwrapEnvelope(r.data)),
}
