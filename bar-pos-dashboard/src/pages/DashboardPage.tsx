import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Tag, Package, Wine, Armchair, Monitor, Download } from 'lucide-react'
import { categoriesApi } from '../api/categories.api'
import { productsApi } from '../api/products.api'
import { tablesApi } from '../api/tables.api'
import { downloadsApi, type InstallerInfo } from '../api/downloads.api'
import type { Category, Product } from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { Badge } from '../components/Badge'
import { Table, type Column } from '../components/Table'

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(0)} KB`
  return `${bytes} B`
}

function DownloadCard() {
  const [info, setInfo] = useState<InstallerInfo | null>(null)
  const [loadingInfo, setLoadingInfo] = useState(true)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    downloadsApi.latestInfo()
      .then(setInfo)
      .catch(() => setUnavailable(true))
      .finally(() => setLoadingInfo(false))
  }, [])

  return (
    <div className="mb-8 overflow-hidden rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50 to-slate-50 p-5 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Monitor className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Instalador de BarPOS</p>
            <p className="mt-0.5 text-sm text-slate-500">
              Descarga la última versión disponible para Windows.
            </p>
            {loadingInfo && (
              <span className="mt-1.5 inline-block h-4 w-32 animate-pulse rounded bg-slate-200" />
            )}
            {!loadingInfo && info && (
              <p className="mt-1 text-xs text-slate-400">
                <span className="font-semibold text-blue-600">v{info.version}</span>
                {' · '}
                {formatBytes(info.size)}
                {' · '}
                {new Date(info.updatedAt).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' })}
              </p>
            )}
            {!loadingInfo && unavailable && (
              <p className="mt-1 text-xs text-slate-400">No hay instalador disponible en este momento.</p>
            )}
          </div>
        </div>

        {!unavailable && (
          <a
            href="/api/downloads/barpos/latest"
            download
            className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${
              loadingInfo
                ? 'pointer-events-none bg-blue-400'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            <Download className="h-4 w-4" />
            Descargar para Windows
          </a>
        )}
      </div>
    </div>
  )
}

export function DashboardPage() {
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [tablesCount, setTablesCount] = useState(0)
  const [measureCount, setMeasureCount] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const [cats, tbls] = await Promise.all([categoriesApi.getAll(), tablesApi.getAll()])
        const allProducts = await productsApi.getAll()
        let measures = 0
        const bottleIds = cats.filter((c) => c.isBottleCategory).map((c) => c.id)
        for (const cid of bottleIds) {
          const list = await productsApi.getAll(cid)
          for (const p of list) measures += p.measures?.length ?? 0
        }
        if (!cancelled) {
          setCategories(cats)
          setProducts(allProducts)
          setTablesCount(tbls.length)
          setMeasureCount(measures)
        }
      } catch (e) {
        if (!cancelled) toast.error(getErrorMessage(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [])

  const countByCategory = (catId: number) => products.filter((p) => p.categoryId === catId).length

  type Row = Category & Record<string, unknown>
  const columns: Column<Row>[] = [
    {
      key: 'icon',
      label: 'Ícono',
      render: (c) => (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-lg">
          {c.icon}
        </span>
      ),
    },
    { key: 'name', label: 'Nombre' },
    {
      key: 'pc',
      label: 'Productos',
      render: (c) => (
        <span className="tabular-nums font-semibold text-slate-900">{countByCategory(c.id)}</span>
      ),
    },
    {
      key: 'type',
      label: 'Tipo',
      render: (c) =>
        c.isBottleCategory ? (
          <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">
            Con medidas
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
            Precio fijo
          </span>
        ),
    },
    { key: 'active', label: 'Estado', render: (c) => <Badge active={c.active} /> },
  ]

  const cards = [
    { label: 'Categorías', value: categories.length, icon: Tag, bg: 'bg-violet-50', iconColor: 'text-violet-600' },
    { label: 'Productos', value: products.length, icon: Package, bg: 'bg-amber-50', iconColor: 'text-amber-600' },
    { label: 'Medidas', value: measureCount, icon: Wine, bg: 'bg-cyan-50', iconColor: 'text-cyan-600' },
    { label: 'Mesas', value: tablesCount, icon: Armchair, bg: 'bg-emerald-50', iconColor: 'text-emerald-600' },
  ]

  return (
    <div>
      <PageHeader title="Panel de Control" description="Resumen de tu restaurante" />

      {/* KPI Cards */}
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ label, value, icon: Icon, bg, iconColor }) => (
          <div key={label} className="card-hover p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
                  {loading ? <span className="inline-block h-8 w-12 animate-pulse rounded-md bg-slate-100" /> : value}
                </p>
              </div>
              <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${bg}`}>
                <Icon className={`h-6 w-6 ${iconColor}`} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Download card */}
      <DownloadCard />

      {/* Categories table */}
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900">Categorías</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
          {categories.length}
        </span>
      </div>
      <Table<Row>
        columns={columns}
        data={categories as Row[]}
        isLoading={loading}
        emptyMessage="No hay categorías"
        getRowKey={(c) => c.id}
      />
    </div>
  )
}
