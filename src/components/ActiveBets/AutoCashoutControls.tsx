import { useShallow } from 'zustand/react/shallow';
import { useAutoCashoutStore } from '../../store/autoCashoutStore';

interface AutoCashoutControlsProps {
  selectedCount: number;
  onCashoutSelected: () => void;
  onCopySelectedIds?: () => void;
}

const inputClass =
  'bg-[var(--app-bg-card)] border text-xs px-2 py-1 rounded outline-none transition-all focus:ring-2 focus:ring-[var(--app-accent)]';

export function AutoCashoutControls({ selectedCount, onCashoutSelected, onCopySelectedIds }: AutoCashoutControlsProps) {
  const { enabled, mode, targetUsd, targetMultiple, maxOpenLegs, minFairPct, lastRunAt, setEnabled, update } = useAutoCashoutStore(
    useShallow((s) => ({
      enabled: s.enabled,
      mode: s.mode,
      targetUsd: s.targetUsd,
      targetMultiple: s.targetMultiple,
      maxOpenLegs: s.maxOpenLegs,
      minFairPct: s.minFairPct,
      lastRunAt: s.lastRunAt,
      setEnabled: s.setEnabled,
      update: s.update,
    }))
  );
  const borderColor = enabled ? 'var(--app-accent)' : 'var(--app-border)';
  const title = enabled
    ? `Runs in the background every minute, also when this tab is closed.${lastRunAt ? ` Last check ${new Date(lastRunAt).toLocaleTimeString()}.` : ''}`
    : 'Auto cashout runs in the background while the app is open.';

  return (
    <div
      className="flex items-center gap-3 px-4 py-2 border-l border-r transition-all duration-300"
      style={{
        borderColor: 'var(--app-border)',
        ...(enabled ? { background: 'rgba(var(--app-accent-rgb), 0.06)', boxShadow: 'inset 0 0 20px rgba(var(--app-accent-rgb), 0.08)' } : {}),
      }}
      title={title}
    >
      {selectedCount > 0 && (
        <>
          {onCopySelectedIds && (
            <button
              type="button"
              onClick={onCopySelectedIds}
              className="text-xs font-bold px-3 py-1.5 rounded hover:opacity-90 transition-opacity"
              style={{ background: 'var(--app-bg-card)', color: 'var(--app-text)', border: '1px solid var(--app-border)' }}
              title="Copy selected sport: IDs"
            >
              Copy IDs ({selectedCount})
            </button>
          )}
          <button
            type="button"
            onClick={onCashoutSelected}
            className="text-xs font-bold px-3 py-1.5 rounded hover:opacity-90 transition-opacity"
            style={{ background: 'var(--app-accent)', color: 'var(--app-bg-deep)' }}
          >
            Cashout Selected ({selectedCount})
          </button>
        </>
      )}
      <div className="h-6 w-px mx-1" style={{ background: 'var(--app-border)' }} />
      <div className="flex items-center gap-2">
        <div className="relative flex items-center">
          <input
            type="checkbox"
            id="auto-cashout-toggle"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="peer sr-only"
          />
          <label
            htmlFor="auto-cashout-toggle"
            className="w-9 h-5 rounded-full cursor-pointer transition-colors relative"
            style={{ background: enabled ? 'var(--app-accent)' : 'var(--app-border)' }}
          >
            <div
              className={`absolute top-1 left-1 bg-white w-3 h-3 rounded-full transition-transform ${enabled ? 'translate-x-4' : ''}`}
            />
          </label>
        </div>
        <span className="text-xs font-bold" style={{ color: enabled ? 'var(--app-accent)' : 'var(--app-text-muted)' }}>
          AUTO CASHOUT ≥
        </span>
        {mode === 'multiple' ? (
          <input
            type="number"
            min={1}
            step="0.1"
            aria-label="Auto cashout target multiple of stake"
            className={`${inputClass} w-16`}
            style={{ borderColor, color: 'var(--app-text)' }}
            value={targetMultiple}
            onChange={(e) => update({ targetMultiple: Math.max(0, Number(e.target.value) || 0) })}
          />
        ) : (
          <input
            type="number"
            min={0}
            aria-label="Auto cashout target in USD"
            className={`${inputClass} w-20`}
            style={{ borderColor, color: 'var(--app-text)' }}
            value={targetUsd}
            onChange={(e) => update({ targetUsd: Math.max(0, Number(e.target.value) || 0) })}
          />
        )}
        <select
          aria-label="Auto cashout unit"
          className={inputClass}
          style={{ borderColor, color: 'var(--app-text)' }}
          value={mode}
          onChange={(e) => update({ mode: e.target.value === 'multiple' ? 'multiple' : 'usd' })}
        >
          <option value="usd">USD</option>
          <option value="multiple">× stake</option>
        </select>
        <select
          aria-label="Only bets with at most this many open legs"
          className={inputClass}
          style={{ borderColor, color: 'var(--app-text)' }}
          value={String(maxOpenLegs || 0)}
          onChange={(e) => update({ maxOpenLegs: Number(e.target.value) || 0 })}
          title="Only cash out bets with at most this many open legs"
        >
          <option value="0">any open legs</option>
          <option value="1">≤ 1 open leg</option>
          <option value="2">≤ 2 open legs</option>
          <option value="3">≤ 3 open legs</option>
        </select>
        <select
          aria-label="Only cash out when the offer is at least this share of the fair value"
          className={inputClass}
          style={{ borderColor, color: 'var(--app-text)' }}
          value={String(minFairPct || 0)}
          onChange={(e) => update({ minFairPct: Number(e.target.value) || 0 })}
          title="Fair value = payout × no-margin win chance of the open legs (from current odds). Stake's offer is usually 80–95% of it."
        >
          <option value="0">any offer</option>
          <option value="85">offer ≥ 85% fair</option>
          <option value="90">offer ≥ 90% fair</option>
          <option value="95">offer ≥ 95% fair</option>
          <option value="100">offer ≥ fair</option>
        </select>
      </div>
    </div>
  );
}
