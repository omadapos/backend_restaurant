import type { Table } from '@/types';

type Props = {
  open: boolean;
  mode: 'move' | 'merge';
  selectedCount?: number;
  tables: Table[];
  openOrderTableIds: Set<number>;
  onSelect: (tableId: number) => void;
  onClose: () => void;
};

export default function MoveTableModal({
  open,
  mode,
  selectedCount = 0,
  tables,
  openOrderTableIds,
  onSelect,
  onClose,
}: Props) {
  if (!open) return null;

  const title =
    mode === 'merge'
      ? 'Unir mesa con…'
      : `Mover ${selectedCount} ítem${selectedCount !== 1 ? 's' : ''} a…`;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px] app-no-drag"
      onClick={onClose}
    >
      <div
        className="modal-enter w-full max-w-sm rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--bg2)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 text-lg font-bold text-[var(--text)]">{title}</h3>

        {tables.length === 0 ? (
          <p className="text-center text-sm text-[var(--text3)]">No hay otras mesas disponibles</p>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto scrollbar-emerald">
            {tables.map((t) => {
              const hasOrder = openOrderTableIds.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelect(t.id)}
                  className="app-no-drag flex w-full items-center justify-between rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg3)] px-4 py-3 text-left transition hover:border-[var(--green)] hover:bg-[var(--bg4)] active:scale-[0.98]"
                >
                  <span className="font-semibold text-[var(--text)]">{t.name}</span>
                  {hasOrder ? (
                    <span className="rounded-full border border-[var(--amber)]/50 bg-[var(--amber)]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--amber)]">
                      Abierta
                    </span>
                  ) : (
                    <span className="rounded-full border border-[var(--green2)] bg-[var(--green-dim)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--green)]">
                      Libre
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="app-no-drag mt-4 min-h-[44px] w-full rounded-[var(--radius)] border border-[var(--border2)] text-sm font-semibold text-[var(--text3)] hover:border-[var(--red)]/50 hover:text-[var(--red)]"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
