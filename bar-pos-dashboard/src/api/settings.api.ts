import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope } from '../types'

export type BusinessSettings = {
  currencyCode: string
  currencyLocale: string
}

export const settingsApi = {
  async getBusinessSettings(): Promise<BusinessSettings> {
    const res = await api.get<ApiEnvelope<BusinessSettings>>('/api/settings/business')
    return unwrapEnvelope(res.data)
  },

  async updateBusinessSettings(data: Partial<BusinessSettings>): Promise<BusinessSettings> {
    const res = await api.put<ApiEnvelope<BusinessSettings>>('/api/settings/business', data)
    return unwrapEnvelope(res.data)
  },
}
