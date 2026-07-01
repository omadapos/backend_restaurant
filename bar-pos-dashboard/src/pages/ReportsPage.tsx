import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import {
  BarChart3,
  Banknote,
  Clock,
  LayoutGrid,
  Armchair,
  TrendingUp,
} from 'lucide-react'
import { reportsApi } from '../api/reports.api'
import type {
  ReportByCategory,
  ReportByHour,
  ReportByProduct,
  ReportByTable,
  ReportSummary,
} from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { Table, type Column } from '../components/Table'

const REPORT_TZ = import.meta.env.VITE_REPORT_TZ ?? 'America/New_York'

/** YYYY-MM-DD en la zona de reportes (alineado con REPORT_TZ del API). */
function dateYMDInReportTz(d: Date) {
  return d.toLocaleDateString('en-CA', { timeZone: REPORT_TZ })
}

function ymdAddDays(ymd: string, deltaDays: number) {
  const [y, m, day] = ymd.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, day))
  t.setUTCDate(t.getUTCDate() + deltaDays)
  const yy = t.getUTCFullYear()
  const mm = String(t.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(t.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

function formatMoney(n: number) {
  return `$${Number(n).toLocaleString('es-DO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function ReportsPage() {
  const [date, setDate] = useState(() => dateYMDInReportTz(new Date()))
  const [loading, setLoading] = useState(true)
  const [summary, setSummary] = useState<ReportSummary | null>(null)
  const [byCategory, setByCategory] = useState<ReportByCategory[]>([])
  const [byTable, setByTable] = useState<ReportByTable[]>([])
  const [byHour, setByHour] = useState<ReportByHour[]>([])
  const [byProduct, setByProduct] = useState<ReportByProduct[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [s, cat, tbl, hr, prod] = await Promise.all([
        reportsApi.summary(date, date),
        reportsApi.byCategory(date, date),
        reportsApi.byTable(date, date),
        reportsApi.byHour(date),
        reportsApi.byProduct(date, date),
      ])
      setSummary(s)
      setByCategory(
        [...cat].sort((a, b) => b.itemsSold - a.itemsSold || b.total - a.total),
      )
      setByTable(
        [...tbl].sort((a, b) => b.total - a.total || b.itemsSold - a.itemsSold),
      )
      setByHour(hr)
      setByProduct(
        [...prod].sort((a, b) => b.itemsSold - a.itemsSold).slice(0, 15),
      )
    } catch (e) {
      toast.error(getErrorMessage(e))
      setSummary(null)
      setByCategory([])
      setByTable([])
      setByHour([])
      setByProduct([])
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => {
    void load()
  }, [load])

  const setToday = () => setDate(dateYMDInReportTz(new Date()))
  const setYesterday = () => setDate(ymdAddDays(dateYMDInReportTz(new Date()), -1))

  const categoryColumns: Column<ReportByCategory>[] = useMemo(
    () => [
      { key: 'categoryName', label: 'Categoría' },
      {
        key: 'itemsSold',
        label: 'Cantidad vendida',
        render: (r) => (
          <span className="tabular-nums font-semibold text-slate-900">
            {r.itemsSold}
          </span>
        ),
      },
      {
        key: 'total',
        label: 'Importe',
        render: (r) => (
          <span className="tabular-nums">{formatMoney(r.total)}</span>
        ),
      },
      {
        key: 'percentage',
        label: '% del día',
        render: (r) => (
          <span className="tabular-nums text-slate-600">{r.percentage}%</span>
        ),
      },
    ],
    [],
  )

  const tableColumns: Column<ReportByTable>[] = useMemo(
    () => [
      { key: 'tableName', label: 'Mesa' },
      {
        key: 'ordersCount',
        label: 'Órdenes',
        render: (r) => (
          <span className="tabular-nums">{r.ordersCount}</span>
        ),
      },
      {
        key: 'itemsSold',
        label: 'Ítems',
        render: (r) => (
          <span className="tabular-nums font-medium">{r.itemsSold}</span>
        ),
      },
      {
        key: 'total',
        label: 'Total',
        render: (r) => (
          <span className="tabular-nums">{formatMoney(r.total)}</span>
        ),
      },
    ],
    [],
  )

  const hourColumns: Column<ReportByHour>[] = useMemo(
    () => [
      {
        key: 'hour',
        label: 'Hora',
        render: (r) => (
          <span className="tabular-nums">
            {String(r.hour).padStart(2, '0')}:00 –{' '}
            {String(r.hour).padStart(2, '0')}:59
          </span>
        ),
      },
      {
        key: 'ordersCount',
        label: 'Órdenes',
        render: (r) => (
          <span className="tabular-nums">{r.ordersCount}</span>
        ),
      },
      {
        key: 'total',
        label: 'Ingreso',
        render: (r) => (
          <span className="tabular-nums">{formatMoney(r.total)}</span>
        ),
      },
    ],
    [],
  )

  const productColumns: Column<ReportByProduct>[] = useMemo(
    () => [
      {
        key: 'productName',
        label: 'Producto',
        render: (r) => (
          <span>
            {r.productName}
            {r.measureName ? (
              <span className="ml-1 text-xs font-medium text-slate-500">
                — {r.measureName}
              </span>
            ) : null}
          </span>
        ),
      },
      { key: 'categoryName', label: 'Categoría' },
      {
        key: 'itemsSold',
        label: 'Cantidad',
        render: (r) => (
          <span className="tabular-nums font-semibold">{r.itemsSold}</span>
        ),
      },
      {
        key: 'total',
        label: 'Importe',
        render: (r) => (
          <span className="tabular-nums">{formatMoney(r.total)}</span>
        ),
      },
    ],
    [],
  )

  const kpi = summary
    ? [
        {
          label: 'Órdenes pagadas',
          value: String(summary.orderCount),
          icon: BarChart3,
          color: 'bg-violet-100 text-violet-700',
        },
        {
          label: 'Ítems vendidos',
          value: String(summary.itemCount),
          icon: LayoutGrid,
          color: 'bg-cyan-100 text-cyan-700',
        },
        {
          label: 'Ingreso del día',
          value: formatMoney(summary.totalRevenue),
          icon: TrendingUp,
          color: 'bg-emerald-100 text-emerald-700',
        },
        {
          label: 'Ticket promedio',
          value: formatMoney(summary.averageTicket),
          icon: Banknote,
          color: 'bg-amber-100 text-amber-700',
        },
      ]
    : []

  return (
    <div>
      <PageHeader title="Reportes de ventas" />
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="report-date"
              className="mb-1 block text-xs font-medium text-slate-500"
            >
              Fecha
            </label>
            <input
              id="report-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <button
            type="button"
            onClick={setToday}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Hoy
          </button>
          <button
            type="button"
            onClick={setYesterday}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Ayer
          </button>
        </div>
        <p className="text-sm text-slate-500">
          Solo órdenes marcadas como pagadas en el POS.
        </p>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading
          ? [1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ))
          : kpi.map(({ label, value, icon: Icon, color }) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-xl ${color}`}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm text-slate-500">{label}</p>
                    <p className="truncate text-xl font-bold tabular-nums text-slate-900">
                      {value}
                    </p>
                  </div>
                </div>
              </div>
            ))}
      </div>

      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-800">
        <LayoutGrid className="h-5 w-5 text-violet-600" />
        Ventas por categoría
      </h2>
      <p className="mb-3 text-sm text-slate-500">
        Cantidades e importes agrupados por categoría (líneas de ticket).
      </p>
      <div className="mb-10">
        <Table<ReportByCategory>
          columns={categoryColumns}
          data={byCategory}
          isLoading={loading}
          emptyMessage="No hay ventas en esta fecha"
          getRowKey={(r) => r.categoryName}
        />
      </div>

      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-800">
        <TrendingUp className="h-5 w-5 text-amber-600" />
        Productos más vendidos (top 15)
      </h2>
      <div className="mb-10">
        <Table<ReportByProduct>
          columns={productColumns}
          data={byProduct}
          isLoading={loading}
          emptyMessage="No hay ventas en esta fecha"
          getRowKey={(r) => `${r.productName}::${r.categoryName}::${r.measureName ?? ''}`}
        />
      </div>

      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-800">
        <Armchair className="h-5 w-5 text-emerald-600" />
        Ventas por mesa
      </h2>
      <div className="mb-10">
        <Table<ReportByTable>
          columns={tableColumns}
          data={byTable}
          isLoading={loading}
          emptyMessage="No hay ventas en esta fecha"
          getRowKey={(r) => r.tableName}
        />
      </div>

      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-slate-800">
        <Clock className="h-5 w-5 text-slate-600" />
        Ventas por hora (UTC)
      </h2>
      <p className="mb-3 text-sm text-slate-500">
        Distribución horaria del mismo día; útil para ver picos de consumo.
      </p>
      <Table<ReportByHour>
        columns={hourColumns}
        data={byHour}
        isLoading={loading}
        emptyMessage="No hay datos"
        getRowKey={(r) => r.hour}
      />
    </div>
  )
}
