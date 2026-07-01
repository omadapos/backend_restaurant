import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus, Pencil, KeyRound } from 'lucide-react'
import { waitersApi } from '../api/waiters.api'
import type { WaiterRow } from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { Table } from '../components/Table'

function validPin(pin: string) {
  return /^\d{4,6}$/.test(pin)
}

export function WaitersPage() {
  const [rows, setRows] = useState<WaiterRow[]>([])
  const [loading, setLoading] = useState(true)

  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [editing, setEditing] = useState<WaiterRow | null>(null)

  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { items } = await waitersApi.list({ limit: 200, offset: 0 })
      setRows(items)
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
    setName('')
    setCode('')
    setPin('')
    setCreateOpen(true)
  }

  const openEdit = (w: WaiterRow) => {
    setEditing(w)
    setName(w.name)
    setCode(w.code ?? '')
    setEditOpen(true)
  }

  const openPin = (w: WaiterRow) => {
    setEditing(w)
    setPin('')
    setPinOpen(true)
  }

  const saveCreate = async () => {
    const n = name.trim()
    const c = code.trim().toUpperCase()
    if (n.length < 1) {
      toast.error('Nombre requerido')
      return
    }
    if (c.length < 1 || c.length > 10) {
      toast.error('Código: 1 a 10 caracteres')
      return
    }
    if (!validPin(pin)) {
      toast.error('PIN: 4 a 6 dígitos')
      return
    }
    try {
      await waitersApi.create({ name: n, code: c, pin })
      toast.success('Mesero creado')
      setCreateOpen(false)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const saveEdit = async () => {
    if (!editing) return
    const n = name.trim()
    const c = code.trim().toUpperCase()
    if (n.length < 1) {
      toast.error('Nombre requerido')
      return
    }
    if (c.length < 1 || c.length > 10) {
      toast.error('Código: 1 a 10 caracteres')
      return
    }
    try {
      await waitersApi.update(editing.id, { name: n, code: c })
      toast.success('Mesero actualizado')
      setEditOpen(false)
      setEditing(null)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const savePin = async () => {
    if (!editing) return
    if (!validPin(pin)) {
      toast.error('PIN: 4 a 6 dígitos')
      return
    }
    try {
      await waitersApi.resetPin(editing.id, pin)
      toast.success('PIN actualizado')
      setPinOpen(false)
      setEditing(null)
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const toggleWaiter = async (w: WaiterRow) => {
    try {
      await waitersApi.toggle(w.id)
      toast.success(w.active ? 'Mesero desactivado' : 'Mesero activado')
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  return (
    <div>
      <PageHeader
        title="Meseros (POS)"
        description="Meseros del restaurante activo: PIN para entrar en el terminal POS."
        action={
          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="h-4 w-4" />
            Nuevo mesero
          </button>
        }
      />

      <Table<WaiterRow>
        isLoading={loading}
        data={rows}
        emptyMessage="No hay meseros"
        getRowKey={(r) => r.id}
        columns={[
          { key: 'name', label: 'Nombre' },
          {
            key: 'code',
            label: 'Código',
            render: (r) => (
              <span className="font-mono text-xs text-slate-600">{r.code ?? '—'}</span>
            ),
          },
          {
            key: 'active',
            label: 'Estado',
            render: (r) => <Badge active={Boolean(r.active)} />,
          },
          {
            key: 'actions',
            label: '',
            render: (r) => (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEdit(r)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => openPin(r)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  PIN
                </button>
                <ToggleSwitch
                  checked={Boolean(r.active)}
                  onChange={() => void toggleWaiter(r)}
                  aria-label={`Mesero ${r.name} activo`}
                />
              </div>
            ),
          },
        ]}
      />

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo mesero" size="sm">
        <div className="space-y-4">
          <div>
            <label className="label">Nombre *</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Código * (único en el local)</label>
            <input
              className="input font-mono uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={10}
            />
          </div>
          <div>
            <label className="label">PIN * (4–6 dígitos)</label>
            <input
              className="input font-mono tracking-widest"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="off"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" onClick={() => void saveCreate()}>
              Crear
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={editOpen} onClose={() => setEditOpen(false)} title="Editar mesero" size="sm">
        <div className="space-y-4">
          <div>
            <label className="label">Nombre *</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Código *</label>
            <input
              className="input font-mono uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={10}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setEditOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" onClick={() => void saveEdit()}>
              Guardar
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={pinOpen} onClose={() => setPinOpen(false)} title="Nuevo PIN" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Mesero: <strong>{editing?.name}</strong>
          </p>
          <div>
            <label className="label">PIN * (4–6 dígitos)</label>
            <input
              className="input font-mono tracking-widest"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="off"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setPinOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" onClick={() => void savePin()}>
              Guardar PIN
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
