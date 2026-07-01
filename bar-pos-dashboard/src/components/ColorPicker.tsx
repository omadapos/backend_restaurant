export const PRESET_COLORS = [
  '#7c3aed',
  '#d97706',
  '#0891b2',
  '#16a34a',
  '#64748b',
  '#dc2626',
  '#0ea5e9',
  '#f59e0b',
] as const

type Props = {
  value: string
  onChange: (hex: string) => void
}

export function ColorPicker({ value, onChange }: Props) {
  return (
    <div className="flex flex-wrap gap-2">
      {PRESET_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={`relative h-9 w-9 rounded-full border-2 shadow-sm transition hover:scale-105 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${
            value === c ? 'border-indigo-600 ring-2 ring-indigo-200' : 'border-white'
          }`}
          style={{ backgroundColor: c }}
          title={c}
          aria-label={`Color ${c}`}
        >
          {value === c && (
            <span className="absolute inset-0 flex items-center justify-center text-xs text-white drop-shadow">
              ✓
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
