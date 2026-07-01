import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Save } from 'lucide-react'
import { settingsApi, type BusinessSettings } from '../api/settings.api'
import { getErrorMessage } from '../lib/errors'
import { PageHeader } from '../components/PageHeader'

const CURRENCIES: { code: string; label: string; locale: string }[] = [
  { code: 'COP', label: 'Peso colombiano (COP)', locale: 'es-CO' },
  { code: 'USD', label: 'Dólar estadounidense (USD)', locale: 'en-US' },
  { code: 'MXN', label: 'Peso mexicano (MXN)', locale: 'es-MX' },
  { code: 'EUR', label: 'Euro (EUR)', locale: 'es-ES' },
  { code: 'ARS', label: 'Peso argentino (ARS)', locale: 'es-AR' },
  { code: 'BRL', label: 'Real brasileño (BRL)', locale: 'pt-BR' },
]

function formatPreview(code: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(12500)
  } catch {
    return '—'
  }
}

export function SettingsPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [currencyCode, setCurrencyCode] = useState('COP')
  const [currencyLocale, setCurrencyLocale] = useState('es-CO')
  const [original, setOriginal] = useState<BusinessSettings | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const data = await settingsApi.getBusinessSettings()
        setCurrencyCode(data.currencyCode)
        setCurrencyLocale(data.currencyLocale)
        setOriginal(data)
      } catch (e) {
        toast.error(getErrorMessage(e))
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const handleCurrencyChange = (code: string) => {
    setCurrencyCode(code)
    const found = CURRENCIES.find((c) => c.code === code)
    if (found) setCurrencyLocale(found.locale)
  }

  const isDirty =
    original !== null &&
    (currencyCode !== original.currencyCode || currencyLocale !== original.currencyLocale)

  const save = async () => {
    setSaving(true)
    try {
      const updated = await settingsApi.updateBusinessSettings({ currencyCode, currencyLocale })
      setOriginal(updated)
      toast.success('Configuración guardada')
    } catch (e) {
      toast.error(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-brand-400 border-t-transparent" />
        Cargando configuración…
      </div>
    )
  }

  return (
    <div className="max-w-xl">
      <PageHeader
        title="Configuración del negocio"
        description="Ajusta la moneda y el formato de precios para este restaurante."
      />

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
        {/* Moneda */}
        <div className="space-y-2">
          <label className="label">Moneda</label>
          <select
            className="input"
            value={currencyCode}
            onChange={(e) => handleCurrencyChange(e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {/* Locale */}
        <div className="space-y-2">
          <label className="label">
            Locale de formato{' '}
            <span className="font-normal text-slate-400">(para Intl.NumberFormat)</span>
          </label>
          <input
            className="input"
            value={currencyLocale}
            onChange={(e) => setCurrencyLocale(e.target.value)}
            placeholder="ej. es-CO, en-US"
          />
          <p className="text-xs text-slate-400">
            Puedes ajustarlo manualmente si necesitas un formato regional diferente.
          </p>
        </div>

        {/* Vista previa */}
        <div className="rounded-lg bg-slate-50 px-4 py-3 border border-slate-100">
          <p className="text-xs font-medium text-slate-500 mb-1">Vista previa</p>
          <p className="text-xl font-bold text-slate-800 tabular-nums">
            {formatPreview(currencyCode, currencyLocale)}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            Ejemplo con 12.500 unidades
          </p>
        </div>

        {/* Guardar */}
        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={() => void save()}
            className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  )
}
