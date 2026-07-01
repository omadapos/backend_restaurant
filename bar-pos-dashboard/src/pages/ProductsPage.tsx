import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus } from 'lucide-react'
import { categoriesApi } from '../api/categories.api'
import { productsApi } from '../api/products.api'
import type { Category, Product } from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { Table, type Column } from '../components/Table'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { ProductMeasuresModal } from '../components/ProductMeasuresModal'

export function ProductsPage() {
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [filterCatId, setFilterCatId] = useState<number | 'all'>('all')
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [formName, setFormName] = useState('')
  const [formCatId, setFormCatId] = useState<number | ''>('')
  const [formPrice, setFormPrice] = useState('')
  const [formImageUrl, setFormImageUrl] = useState('')
  const [measuresModal, setMeasuresModal] = useState<{
    id: number
    name: string
  } | null>(null)

  const catById = Object.fromEntries(categories.map((c) => [c.id, c])) as Record<
    number,
    Category
  >

  const loadCategories = useCallback(async () => {
    const data = await categoriesApi.getAll()
    setCategories(data)
  }, [])

  const loadProducts = useCallback(async () => {
    setLoading(true)
    try {
      const data =
        filterCatId === 'all'
          ? await productsApi.getAll()
          : await productsApi.getAll(filterCatId)
      setProducts(data)
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [filterCatId])

  useEffect(() => {
    void loadCategories()
  }, [loadCategories])

  useEffect(() => {
    void loadProducts()
  }, [loadProducts])

  const openCreate = () => {
    setEditing(null)
    setFormName('')
    setFormCatId(categories[0]?.id ?? '')
    setFormPrice('')
    setFormImageUrl('')
    setModalOpen(true)
  }

  const openEdit = (p: Product) => {
    setEditing(p)
    setFormName(p.name)
    setFormCatId(p.categoryId ?? '')
    setFormPrice(String(p.price))
    setFormImageUrl(p.imageUrl ?? '')
    setModalOpen(true)
  }

  const selectedCat =
    formCatId === '' ? undefined : catById[formCatId as number]
  const hidePrice = Boolean(selectedCat?.isBottleCategory)

  const saveProduct = async () => {
    const n = formName.trim()
    if (n.length < 1) {
      toast.error('Nombre requerido')
      return
    }
    if (formCatId === '') {
      toast.error('Selecciona una categoría')
      return
    }
    const price = hidePrice ? 0 : Number(formPrice)
    if (!hidePrice && (!Number.isFinite(price) || price < 0)) {
      toast.error('Precio inválido')
      return
    }
    const imageUrl = formImageUrl.trim() || null
    try {
      if (editing) {
        await productsApi.update(editing.id, {
          name: n,
          categoryId: formCatId as number,
          price,
          imageUrl,
        })
        toast.success('Producto actualizado')
      } else {
        await productsApi.create({
          categoryId: formCatId as number,
          name: n,
          price,
          imageUrl,
        })
        toast.success('Producto creado')
      }
      setModalOpen(false)
      await loadProducts()
      await loadCategories()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const toggleProduct = async (p: Product) => {
    try {
      await productsApi.toggle(p.id)
      toast.success(p.active ? 'Producto desactivado' : 'Producto activado')
      await loadProducts()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  type Row = Product & Record<string, unknown>
  const columns: Column<Row>[] = [
    {
      key: 'imageUrl',
      label: '',
      render: (p) =>
        p.imageUrl ? (
          <img
            src={p.imageUrl}
            alt={p.name}
            className="h-9 w-9 rounded-md object-cover ring-1 ring-slate-200"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
          />
        ) : (
          <div className="h-9 w-9 rounded-md bg-slate-100" />
        ),
    },
    { key: 'name', label: 'Nombre' },
    {
      key: 'categoryId',
      label: 'Categoría',
      render: (p) => {
        const c = p.categoryId != null ? catById[p.categoryId] : undefined
        return c ? (
          <span>
            <span className="mr-1">{c.icon}</span>
            {c.name}
          </span>
        ) : (
          '—'
        )
      },
    },
    {
      key: 'price',
      label: 'Precio',
      render: (p) => {
        const c = p.categoryId != null ? catById[p.categoryId] : undefined
        if (c?.isBottleCategory) {
          return (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">—</span>
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800">
                Ver medidas
              </span>
            </div>
          )
        }
        return (
          <span className="font-medium tabular-nums">
            ${Number(p.price).toLocaleString('es-DO')}
          </span>
        )
      },
    },
    {
      key: 'active',
      label: 'Estado',
      render: (p) => <Badge active={p.active} />,
    },
    {
      key: 'actions',
      label: 'Acciones',
      render: (p) => {
        const c = p.categoryId != null ? catById[p.categoryId] : undefined
        return (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEdit(p)}
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50"
            >
              Editar
            </button>
            <ToggleSwitch
              checked={p.active}
              onChange={() => void toggleProduct(p)}
              aria-label={`Activo ${p.name}`}
            />
            {c?.isBottleCategory && (
              <button
                type="button"
                onClick={() => setMeasuresModal({ id: p.id, name: p.name })}
                className="rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100"
              >
                Medidas
              </button>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div>
      <PageHeader
        title="Productos"
        action={
          <button
            type="button"
            onClick={openCreate}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Nuevo producto
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilterCatId('all')}
          className={`rounded-full px-3 py-1.5 text-sm font-medium ${
            filterCatId === 'all'
              ? 'bg-indigo-600 text-white'
              : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
          }`}
        >
          Todas
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setFilterCatId(c.id)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              filterCatId === c.id
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            {c.icon} {c.name}
          </button>
        ))}
      </div>

      <Table<Row>
        columns={columns}
        data={products as Row[]}
        isLoading={loading}
        emptyMessage="No hay productos en este filtro"
        getRowKey={(p) => p.id}
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar producto' : 'Nuevo producto'}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Nombre *
            </label>
            <input
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Categoría *
            </label>
            <select
              value={formCatId === '' ? '' : String(formCatId)}
              onChange={(e) =>
                setFormCatId(e.target.value ? Number(e.target.value) : '')
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Selecciona categoría</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.icon} {c.name}
                </option>
              ))}
            </select>
          </div>
          {hidePrice ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Este producto usa medidas. Configura precios en la sección Medidas
              después de guardar.
            </p>
          ) : (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Precio *
              </label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500">$</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={formPrice}
                  onChange={(e) => setFormPrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Imagen (URL)
            </label>
            <input
              type="url"
              placeholder="https://..."
              value={formImageUrl}
              onChange={(e) => setFormImageUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            {formImageUrl.trim() && (
              <img
                src={formImageUrl.trim()}
                alt="preview"
                className="mt-2 h-20 w-20 rounded-lg object-cover ring-1 ring-slate-200"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
            )}
          </div>
          <div className="flex justify-end gap-2 border-t pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void saveProduct()}
              className="btn-primary"
            >
              Guardar
            </button>
          </div>
        </div>
      </Modal>

      {measuresModal && (
        <ProductMeasuresModal
          isOpen
          onClose={() => setMeasuresModal(null)}
          productId={measuresModal.id}
          productName={measuresModal.name}
          onChanged={() => void loadProducts()}
        />
      )}
    </div>
  )
}
