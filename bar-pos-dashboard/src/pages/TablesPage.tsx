import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { tablesApi } from '../api/tables.api'
import type { BarTable } from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { ConfirmDialog } from '../components/ConfirmDialog'

const CAPACITY_OPTIONS = [2, 4, 6, 8, 10, 12]

export function TablesPage() {
  const [tables, setTables] = useState<BarTable[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<BarTable | null>(null)
  const [name, setName] = useState('')
  const [capacity, setCapacity] = useState(4)
  const [deleteTarget, setDeleteTarget] = useState<BarTable | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await tablesApi.getAll()
      setTables(data)
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setName('')
    setCapacity(4)
    setModalOpen(true)
  }

  const openEdit = (t: BarTable) => {
    setEditing(t)
    setName(t.name)
    setCapacity(t.capacity)
    setModalOpen(true)
  }

  const save = async () => {
    const n = name.trim()
    if (n.length < 1) {
      toast.error('Nombre requerido')
      return
    }
    try {
      if (editing) {
        await tablesApi.update(editing.id, { name: n, capacity })
        toast.success('Mesa actualizada')
      } else {
        await tablesApi.create({ name: n, capacity })
        toast.success('Mesa creada')
      }
      setModalOpen(false)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const toggleTable = async (t: BarTable) => {
    try {
      await tablesApi.toggle(t.id)
      toast.success(t.active ? 'Mesa desactivada' : 'Mesa activada')
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await tablesApi.delete(deleteTarget.id)
      toast.success('Mesa eliminada')
      setDeleteTarget(null)
      await load()
    } catch (e) {
      const msg = getErrorMessage(e)
      if (msg.includes('open orders') || msg.includes('orden')) {
        toast.error(
          'No se puede eliminar — hay una orden abierta en esta mesa.',
        )
      } else {
        toast.error(msg)
      }
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Mesas"
        action={
          <button
            type="button"
            onClick={openCreate}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Nueva mesa
          </button>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-xl bg-slate-100"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {tables.map((t) => (
            <div
              key={t.id}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
            >
              <h3 className="text-lg font-semibold text-slate-900">{t.name}</h3>
              <p className="mt-1 text-sm text-slate-500">
                {t.capacity} personas
              </p>
              <div className="mt-3">
                <Badge active={t.active} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => openEdit(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
                <ToggleSwitch
                  checked={t.active}
                  onChange={() => void toggleTable(t)}
                  aria-label={`Mesa ${t.name} activa`}
                />
                <button
                  type="button"
                  onClick={() => setDeleteTarget(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar mesa' : 'Nueva mesa'}
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Nombre *
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Capacidad (personas)
            </label>
            <select
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              {CAPACITY_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void save()}
              className="btn-primary"
            >
              Guardar
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={deleteTarget != null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Eliminar mesa"
        message={
          deleteTarget
            ? `¿Eliminar la mesa "${deleteTarget.name}"? Solo es posible si no tiene órdenes abiertas.`
            : ''
        }
        confirmLabel="Eliminar"
        isLoading={deleting}
        destructive
      />
    </div>
  )
}
