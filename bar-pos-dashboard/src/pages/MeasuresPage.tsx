import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { categoriesApi } from '../api/categories.api'
import { productsApi } from '../api/products.api'
import type { Product } from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { MeasuresEditor } from '../components/MeasuresEditor'
import { EmptyState } from '../components/EmptyState'

export function MeasuresPage() {
  const [bottleProducts, setBottleProducts] = useState<Product[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const cats = await categoriesApi.getAll()
      const bottleCats = cats.filter((c) => c.isBottleCategory)
      const merged: Product[] = []
      for (const c of bottleCats) {
        const prods = await productsApi.getAll(c.id)
        merged.push(...prods)
      }
      setBottleProducts(merged)
      setSelectedId((prev) => {
        if (prev != null && merged.some((p) => p.id === prev)) return prev
        return merged[0]?.id ?? null
      })
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const selected = useMemo(
    () => bottleProducts.find((p) => p.id === selectedId) ?? null,
    [bottleProducts, selectedId],
  )

  return (
    <div>
      <PageHeader title="Medidas por licor" />
      <div className="mb-6 max-w-xl">
        <label className="mb-1 block text-sm font-medium text-slate-700">
          Licor / botella
        </label>
        <select
          value={selectedId ?? ''}
          onChange={(e) =>
            setSelectedId(e.target.value ? Number(e.target.value) : null)
          }
          disabled={loading || bottleProducts.length === 0}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        >
          {bottleProducts.length === 0 && <option value="">—</option>}
          {bottleProducts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
      ) : !selected ? (
        <EmptyState
          title="No hay productos tipo botella"
          description="Crea una categoría con medidas y añade licores en Productos."
        />
      ) : (
        <MeasuresEditor
          productId={selected.id}
          productName={selected.name}
          onChanged={load}
        />
      )}
    </div>
  )
}
