import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus, Pencil, KeyRound, Hash, Trash2 } from 'lucide-react'
import { usersApi } from '../api/users.api'
import type { DashboardUser } from '../types'
import { getErrorMessage } from '../lib/errors'
import { useAuth } from '../context/AuthContext'
import { PageHeader } from '../components/PageHeader'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Table } from '../components/Table'

export function UsersPage() {
  const { user: authUser } = useAuth()
  const isSuper = authUser?.role === 'super'
  const [rows, setRows] = useState<DashboardUser[]>([])
  const [loading, setLoading] = useState(true)

  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [pwdOpen, setPwdOpen] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const [editing, setEditing] = useState<DashboardUser | null>(null)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [role, setRole] = useState<'admin' | 'super' | 'cashier'>('admin')
  const [deleteTarget, setDeleteTarget] = useState<DashboardUser | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await usersApi.list()
      setRows(data)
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
    setUsername('')
    setPassword('')
    setRole('admin')
    setCreateOpen(true)
  }

  const openEdit = (u: DashboardUser) => {
    setEditing(u)
    setUsername(u.username)
    const r = u.role ?? 'admin'
    setRole(r === 'super' ? 'super' : r === 'cashier' ? 'cashier' : 'admin')
    setEditOpen(true)
  }

  const openPwd = (u: DashboardUser) => {
    setEditing(u)
    setPassword('')
    setPwdOpen(true)
  }

  const openPin = (u: DashboardUser) => {
    setEditing(u)
    setPin('')
    setPinOpen(true)
  }

  const saveCreate = async () => {
    const u = username.trim()
    if (u.length < 1) {
      toast.error('Usuario requerido')
      return
    }
    if (password.length < 6) {
      toast.error('La contraseña debe tener al menos 6 caracteres')
      return
    }
    try {
      await usersApi.create({
        username: u,
        password,
        role,
      })
      toast.success('Usuario creado')
      setCreateOpen(false)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const saveEdit = async () => {
    if (!editing) return
    const u = username.trim()
    if (u.length < 1) {
      toast.error('Usuario requerido')
      return
    }
    try {
      await usersApi.update(editing.id, { username: u, role })
      toast.success('Usuario actualizado')
      setEditOpen(false)
      setEditing(null)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const savePwd = async () => {
    if (!editing) return
    if (password.length < 6) {
      toast.error('La contraseña debe tener al menos 6 caracteres')
      return
    }
    try {
      await usersApi.resetPassword(editing.id, password)
      toast.success('Contraseña actualizada')
      setPwdOpen(false)
      setEditing(null)
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const savePin = async () => {
    if (!editing) return
    if (!/^\d{4}$/.test(pin)) {
      toast.error('El PIN debe ser exactamente 4 dígitos')
      return
    }
    try {
      await usersApi.setPin(editing.id, pin)
      toast.success('PIN actualizado')
      setPinOpen(false)
      setEditing(null)
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const toggleUser = async (u: DashboardUser) => {
    try {
      await usersApi.toggle(u.id)
      toast.success(u.active ? 'Usuario desactivado' : 'Usuario activado')
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await usersApi.delete(deleteTarget.id)
      toast.success('Usuario eliminado')
      setDeleteTarget(null)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Usuarios del panel"
        description="Acceso al dashboard con usuario y contraseña (por tenant)."
        action={
          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="h-4 w-4" />
            Nuevo usuario
          </button>
        }
      />

      <Table<DashboardUser>
        isLoading={loading}
        data={rows}
        emptyMessage="No hay usuarios"
        getRowKey={(r) => r.id}
        columns={[
          { key: 'username', label: 'Usuario' },
          {
            key: 'role',
            label: 'Rol',
            render: (r) => {
              const label =
                r.role === 'cashier'
                  ? 'Cajero'
                  : r.role === 'super'
                    ? 'Super'
                    : r.role === 'admin'
                      ? 'Admin'
                      : (r.role ?? 'admin')
              return (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {label}
                </span>
              )
            },
          },
          {
            key: 'active',
            label: 'Estado',
            render: (r) => <Badge active={Boolean(r.active)} />,
          },
          {
            key: 'createdAt',
            label: 'Alta',
            render: (r) => (
              <span className="text-slate-500">
                {r.createdAt
                  ? new Date(r.createdAt).toLocaleDateString('es', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                  : '—'}
              </span>
            ),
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
                  onClick={() => openPwd(r)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Contraseña
                </button>
                {(r.role === 'admin' || r.role === 'super') && (
                  <button
                    type="button"
                    onClick={() => openPin(r)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50"
                  >
                    <Hash className="h-3.5 w-3.5" />
                    PIN POS
                  </button>
                )}
                <ToggleSwitch
                  checked={Boolean(r.active)}
                  onChange={() => void toggleUser(r)}
                  aria-label={`Usuario ${r.username} activo`}
                />
                <button
                  type="button"
                  disabled={r.id === authUser?.id}
                  onClick={() => setDeleteTarget(r)}
                  title={r.id === authUser?.id ? 'No puedes eliminarte a ti mismo' : undefined}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>
              </div>
            ),
          },
        ]}
      />

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo usuario" size="sm">
        <div className="space-y-4">
          <div>
            <label className="label">Usuario *</label>
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label className="label">Contraseña * (mín. 6)</label>
            <input
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <div>
            <label className="label">Rol</label>
            <select
              className="input"
              value={role}
              onChange={(e) => setRole(e.target.value as 'admin' | 'super' | 'cashier')}
            >
              <option value="admin">Administrador (panel + POS)</option>
              <option value="cashier">Cajero (solo POS — puede cerrar turno)</option>
              {isSuper && <option value="super">Super</option>}
            </select>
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

      <Modal isOpen={editOpen} onClose={() => setEditOpen(false)} title="Editar usuario" size="sm">
        <div className="space-y-4">
          <div>
            <label className="label">Usuario *</label>
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div>
            <label className="label">Rol</label>
            {!isSuper && editing?.role === 'super' ? (
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                Super — solo un usuario super puede modificar este rol.
              </p>
            ) : (
              <select
                className="input"
                value={role}
                onChange={(e) => setRole(e.target.value as 'admin' | 'super' | 'cashier')}
              >
                <option value="admin">Administrador (panel + POS)</option>
                <option value="cashier">Cajero (solo POS — puede cerrar turno)</option>
                {isSuper && <option value="super">Super</option>}
              </select>
            )}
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

      <Modal isOpen={pwdOpen} onClose={() => setPwdOpen(false)} title="Nueva contraseña" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Usuario: <strong>{editing?.username}</strong>
          </p>
          <div>
            <label className="label">Nueva contraseña * (mín. 6)</label>
            <input
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setPwdOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" onClick={() => void savePwd()}>
              Actualizar
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={pinOpen} onClose={() => setPinOpen(false)} title="PIN para POS" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Usuario: <strong>{editing?.username}</strong>
          </p>
          <p className="text-xs text-slate-500">
            Este PIN de 4 dígitos permite acceder al POS directamente sin contraseña.
          </p>
          <div>
            <label className="label">PIN * (4 dígitos)</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              className="input"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              autoComplete="new-password"
              placeholder="••••"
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

      <ConfirmDialog
        isOpen={deleteTarget != null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Eliminar usuario"
        message={
          deleteTarget
            ? `¿Eliminar permanentemente a "${deleteTarget.username}"? No podrá iniciar sesión en el panel.`
            : ''
        }
        confirmLabel="Eliminar"
        isLoading={deleting}
        destructive
      />
    </div>
  )
}
