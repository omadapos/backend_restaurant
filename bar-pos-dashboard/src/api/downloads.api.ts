import { api, unwrapEnvelope } from './client'
import type { ApiEnvelope } from '../types'

export type InstallerInfo = {
  filename: string
  version: string
  size: number
  updatedAt: string
  downloadUrl: string
}

export const downloadsApi = {
  latestInfo: () =>
    api
      .get<ApiEnvelope<InstallerInfo>>('/api/downloads/barpos/latest-info')
      .then((r) => unwrapEnvelope(r.data)),
}
