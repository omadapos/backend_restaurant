import { api, unwrapEnvelope } from './client'
import type {
  ApiEnvelope,
  ReportByCategory,
  ReportByHour,
  ReportByProduct,
  ReportByTable,
  ReportSummary,
} from '../types'

export const reportsApi = {
  summary: (from: string, to: string) =>
    api
      .get<ApiEnvelope<ReportSummary>>('/api/reports/summary', {
        params: { from, to },
      })
      .then((r) => unwrapEnvelope(r.data)),

  byCategory: (from: string, to: string) =>
    api
      .get<ApiEnvelope<ReportByCategory[]>>('/api/reports/by-category', {
        params: { from, to },
      })
      .then((r) => unwrapEnvelope(r.data)),

  byProduct: (from: string, to: string) =>
    api
      .get<ApiEnvelope<ReportByProduct[]>>('/api/reports/by-product', {
        params: { from, to },
      })
      .then((r) => unwrapEnvelope(r.data)),

  byTable: (from: string, to: string) =>
    api
      .get<ApiEnvelope<ReportByTable[]>>('/api/reports/by-table', {
        params: { from, to },
      })
      .then((r) => unwrapEnvelope(r.data)),

  byHour: (date: string) =>
    api
      .get<ApiEnvelope<ReportByHour[]>>('/api/reports/by-hour', {
        params: { date },
      })
      .then((r) => unwrapEnvelope(r.data)),
}
