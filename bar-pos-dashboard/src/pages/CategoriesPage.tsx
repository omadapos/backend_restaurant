import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Plus } from 'lucide-react'
import { categoriesApi } from '../api/categories.api'
import type { Category, PrintStation } from '../types'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'
import { Table, type Column } from '../components/Table'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { ColorPicker } from '../components/ColorPicker'
import { ToggleSwitch } from '../components/ToggleSwitch'

const EMOJI_PRESETS = ['🍹', '🥃', '🍺', '🥤', '🍟', '💧']

const PRINT_STATION_OPTIONS: { value: PrintStation; label: string }[] = [
  { value: 'bar', label: 'Barra' },
  { value: 'kitchen', label: 'Cocina' },
  { value: 'none', label: 'No imprimir' },
]

const PRINT_STATION_LABEL: Record<PrintStation, string> = {
  bar: 'Barra',
  kitchen: 'Cocina',
  none: 'No imprimir',
}

function normalizePrintStation(value: string | undefined): PrintStation {
  if (value === 'kitchen' || value === 'none') return value
  return 'bar'
}

export function CategoriesPage() {
  const [rows, setRows] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('🍹')
  const [color, setColor] = useState('#7c3aed')
  const [isBottle, setIsBottle] = useState(false)
  const [printStation, setPrintStation] = useState<PrintStation>('bar')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await categoriesApi.getAll()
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
    setEditing(null)
    setName('')
    setIcon('🍹')
    setColor('#7c3aed')
    setIsBottle(false)
    setPrintStation('bar')
    setModalOpen(true)
  }

  const openEdit = (c: Category) => {
    setEditing(c)
    setName(c.name)
    setIcon(c.icon)
    setColor(c.color)
    setIsBottle(c.isBottleCategory)
    setPrintStation(normalizePrintStation(c.printStation))
    setModalOpen(true)
  }

  const save = async () => {
    const n = name.trim()
    if (n.length < 2) {
      toast.error('El nombre debe tener al menos 2 caracteres')
      return
    }
    try {
      if (editing) {
        await categoriesApi.update(editing.id, {
          name: n,
          icon,
          color,
          isBottleCategory: isBottle,
          printStation,
        })
        toast.success('Categoría actualizada')
      } else {
        await categoriesApi.create({
          name: n,
          icon,
          color,
          isBottleCategory: isBottle,
          printStation,
        })
        toast.success('Categoría creada')
      }
      setModalOpen(false)
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const toggleRow = async (c: Category) => {
    try {
      await categoriesApi.toggle(c.id)
      toast.success(c.active ? 'Categoría desactivada' : 'Categoría activada')
      await load()
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  type Row = Category & Record<string, unknown>
  const columns: Column<Row>[] = [
    {
      key: 'icon',
      label: 'Ícono',
      render: (c) => <span className="text-xl">{c.icon}</span>,
    },
    { key: 'name', label: 'Nombre' },
    {
      key: 'color',
      label: 'Color',
      render: (c) => (
        <span
          className="inline-block h-6 w-6 rounded-full border border-slate-200 shadow-sm"
          style={{ backgroundColor: c.color }}
          title={c.color}
        />
      ),
    },
    {
      key: 'type',
      label: 'Tipo',
      render: (c) =>
        c.isBottleCategory ? 'Con medidas (botellas)' : 'Precio fijo',
    },
    {
      key: 'printStation',
      label: 'Impresión',
      render: (c) => {
        const station = normalizePrintStation(c.printStation)
        const label = PRINT_STATION_LABEL[station]
        const tone =
          station === 'kitchen'
            ? 'bg-amber-50 text-amber-800 border-amber-200'
            : station === 'none'
              ? 'bg-slate-100 text-slate-600 border-slate-200'
              : 'bg-indigo-50 text-indigo-800 border-indigo-200'
        return (
          <span
            className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}
          >
            {label}
          </span>
        )
      },
    },
    {
      key: 'active',
      label: 'Estado',
      render: (c) => <Badge active={c.active} />,
    },
    {
      key: 'actions',
      label: 'Acciones',
      render: (c) => (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => openEdit(c)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Editar
          </button>
          <ToggleSwitch
            checked={c.active}
            onChange={() => void toggleRow(c)}
            aria-label={`Activa categoría ${c.name}`}
          />
        </div>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Categorías"
        action={
          <button
            type="button"
            onClick={openCreate}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Nueva categoría
          </button>
        }
      />
      <Table<Row>
        columns={columns}
        data={rows as Row[]}
        isLoading={loading}
        emptyMessage="No hay categorías"
        getRowKey={(c) => c.id}
      />

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar categoría' : 'Nueva categoría'}
        size="md"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Nombre *
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="Ej. Cervezas artesanales"
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">
              Ícono (emoji)
            </label>
            <div className="mb-2 flex flex-wrap gap-2">
              {EMOJI_PRESETS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setIcon(e)}
                  className={`rounded-lg border px-2 py-1 text-lg ${
                    icon === e
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
            <input
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              placeholder="Pega un emoji"
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">
              Color
            </label>
            <ColorPicker value={color} onChange={setColor} />
          </div>
          <div>
            <label
              htmlFor="category-print-station"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Estación de impresión
            </label>
            <select
              id="category-print-station"
              value={printStation}
              onChange={(e) => setPrintStation(e.target.value as PrintStation)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              {PRINT_STATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700">
              Tipo de categoría
            </legend>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="ctype"
                checked={!isBottle}
                onChange={() => setIsBottle(false)}
              />
              Precio fijo
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="ctype"
                checked={isBottle}
                onChange={() => setIsBottle(true)}
              />
              Con medidas (botellas)
            </label>
          </fieldset>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
    </div>
  )
}
