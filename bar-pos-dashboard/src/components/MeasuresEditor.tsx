import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { measuresApi } from '../api/measures.api'
import type { Measure } from '../types'
import { getErrorMessage } from '../lib/errors'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { Table, type Column } from './Table'

const PRESET_NAMES = ['Trago', 'Cuarto', 'Media', 'Botella', 'Litro'] as const

type Props = {
  productId: number
  productName: string
  onChanged?: () => void
  /** When false, hides the outer title row (e.g. inside another modal) */
  showTitle?: boolean
}

export function MeasuresEditor({
  productId,
  productName,
  onChanged,
  showTitle = true,
}: Props) {
  const [measures, setMeasures] = useState<Measure[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Measure | null>(null)
  const [formName, setFormName] = useState('')
  const [formPrice, setFormPrice] = useState('')
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await measuresApi.getByProduct(productId)
      setMeasures(data)
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [productId])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setFormName('')
    setFormPrice('')
    setModalOpen(true)
  }

  const openEdit = (m: Measure) => {
    setEditing(m)
    setFormName(m.measureName)
    setFormPrice(String(m.price))
    setModalOpen(true)
  }

  const saveMeasure = async () => {
    const name = formName.trim()
    const price = Number(formPrice)
    if (name.length < 1) {
      toast.error('Nombre de medida requerido')
      return
    }
    if (!Number.isFinite(price) || price < 0) {
      toast.error('Precio inválido')
      return
    }
    try {
      if (editing) {
        await measuresApi.update(editing.id, {
          measureName: name,
          price,
        })
        toast.success('Medida actualizada')
      } else {
        const nextOrder =
          measures.reduce((m, x) => Math.max(m, x.sortOrder ?? 0), 0) + 1
        await measuresApi.create({
          productId,
          measureName: name,
          price,
          sortOrder: nextOrder,
        })
        toast.success('Medida creada')
      }
      setModalOpen(false)
      await load()
      onChanged?.()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const confirmDelete = async () => {
    if (confirmId == null) return
    setDeleting(true)
    try {
      await measuresApi.delete(confirmId)
      toast.success('Medida eliminada')
      setConfirmId(null)
      await load()
      onChanged?.()
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setDeleting(false)
    }
  }

  const columns: Column<Measure>[] = [
    { key: 'measureName', label: 'Medida' },
    {
      key: 'price',
      label: 'Precio',
      render: (m) => (
        <span className="font-medium tabular-nums">
          ${Number(m.price).toLocaleString('es-DO')}
        </span>
      ),
    },
    {
      key: 'sortOrder',
      label: 'Orden',
      render: (m) => m.sortOrder ?? '—',
    },
    {
      key: 'actions',
      label: 'Acciones',
      render: (m) => (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => openEdit(m)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-3.5 w-3.5" />
            Editar
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmId(m.id)
              setConfirmName(m.measureName)
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Borrar
          </button>
        </div>
      ),
    },
  ]

  return (
    <div>
      {showTitle && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">
            Medidas de <strong>{productName}</strong>
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Agregar medida
          </button>
        </div>
      )}
      {!showTitle && (
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Agregar medida
          </button>
        </div>
      )}

      <Table<Measure>
        columns={columns}
        data={measures}
        isLoading={loading}
        emptyMessage="No hay medidas para este producto"
        getRowKey={(m) => m.id}
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar medida' : 'Nueva medida'}
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Nombre de la medida *
            </label>
            <div className="mb-2 flex flex-wrap gap-2">
              {PRESET_NAMES.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setFormName(n)}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-xs hover:bg-slate-50"
                >
                  {n}
                </button>
              ))}
            </div>
            <input
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="Ej. Shot doble"
            />
          </div>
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
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void saveMeasure()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Guardar
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={confirmId != null}
        onClose={() => setConfirmId(null)}
        onConfirm={confirmDelete}
        title="Eliminar medida"
        message={`¿Borrar la medida "${confirmName}" de ${productName}? Esta acción no se puede deshacer.`}
        confirmLabel="Sí, borrar"
        isLoading={deleting}
        destructive
      />
    </div>
  )
}
