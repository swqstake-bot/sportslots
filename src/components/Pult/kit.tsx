import { useState, type ReactNode } from 'react'
import './kit.css'
import { sparkline } from './sparkline'

/* Bausteine für Einstellungen. Außerhalb der neuen Oberfläche brauchen sie eine umgebende Klasse „kit“,
   die die Farben der bisherigen Oberfläche einsetzt. */

export type Setting<T> = readonly [value: T, set: (value: T) => void]

export function Num({ of: [value, set], min = 0, max, step, decimals = false, label, disabled, placeholder, late = false }: {
  of: Setting<number>
  min?: number
  max?: number
  step?: number
  decimals?: boolean
  label: string
  disabled?: boolean
  /** Text für 0 */
  placeholder?: string
  /** Erst beim Verlassen des Feldes oder mit Enter übernehmen: für Grenzen, die schon während des Tippens greifen würden. */
  late?: boolean
}) {
  // Beim Tippen bleibt der Text stehen; übernommen wird nur, was gültig ist.
  const [draft, setDraft] = useState<string | null>(null)
  const shown = placeholder && !value ? '' : String(value)
  const apply = (text: string) => {
    const next = decimals ? parseFloat(text) : parseInt(text, 10)
    if (Number.isFinite(next) && next >= min) set(Math.min(max ?? Infinity, next))
    else if (placeholder) set(0)
  }
  return (
    <input
      type="number"
      className="pult-num"
      aria-label={label}
      min={min}
      max={max}
      step={step ?? (decimals ? 'any' : undefined)}
      value={draft ?? shown}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => {
        setDraft(event.target.value)
        if (!late) apply(event.target.value)
      }}
      onBlur={() => {
        if (late && draft !== null) apply(draft)
        setDraft(null)
      }}
      onKeyDown={(event) => { if (late && event.key === 'Enter') event.currentTarget.blur() }}
    />
  )
}

/** Zeile mit Häkchen; die Werte dahinter sind nur mit Häkchen aktiv. */
export function Check({ of: [checked, set], label, disabled, title, children }: { of: Setting<boolean>; label: string; disabled?: boolean; title?: string; children?: ReactNode }) {
  return (
    <div className="pult-set-row" title={title}>
      <label>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => set(event.target.checked)} />
        <span>{label}</span>
      </label>
      {children && <span className="pult-set-value">{children}</span>}
    </div>
  )
}

export function Row({ label, unit, title, children }: { label: string; unit?: string; title?: string; children: ReactNode }) {
  return (
    <div className="pult-set-row" title={title}>
      <span>{label}</span>
      <span className="pult-set-value">{children}{unit && <small>{unit}</small>}</span>
    </div>
  )
}

/** Beschriftung über einem Feld, das keinen eigenen Baustein hat. */
export function Field({ label, title, wide, children }: { label: string; title?: string; wide?: boolean; children: ReactNode }) {
  return <label className={`pult-set-field${wide ? ' is-wide' : ''}`} title={title}><span>{label}</span>{children}</label>
}

export function Pick<T extends string>({ of: [value, set], options, label, disabled, title }: { of: Setting<T>; options: ReadonlyArray<readonly [value: T, text: string]>; label: string; disabled?: boolean; title?: string }) {
  return (
    <Field label={label} title={title}>
      <select value={value} disabled={disabled} onChange={(event) => set(event.target.value as T)}>
        {!options.some(([id]) => id === value) && <option value={value}>{value}</option>}
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </Field>
  )
}

/** Umschalter zwischen Ansichten. */
export function Segment<T extends string>({ of: [value, set], options, label }: { of: Setting<T>; options: ReadonlyArray<readonly [value: T, text: string]>; label: string }) {
  return (
    <div className="kit-segment" role="group" aria-label={label}>
      {options.map(([id, text]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => set(id)}>{text}</button>)}
    </div>
  )
}

export interface CurrencyOption { value: string | number; label: string }

export function CurrencyPick({ of: [value, set], groups, label, disabled }: {
  of: Setting<string>
  groups: Array<{ label: string; options: CurrencyOption[] }>
  label: string
  disabled?: boolean
}) {
  const filled = groups.filter((group) => group.options.length > 0)
  const known = filled.some((group) => group.options.some((option) => option.value === value))
  return (
    <label className="pult-set-field">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => set(event.target.value)}>
        {!known && <option value={value}>{value.toUpperCase()}</option>}
        {filled.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  )
}

export function Fact({ label, children, tone }: { label: string; children: ReactNode; tone?: 'up' | 'down' | 'flat' }) {
  return <div><dt>{label}</dt><dd className={tone ? `pult-net is-${tone}` : undefined}>{children}</dd></div>
}

/** Ergebnis im Verlauf, mit Nulllinie. */
export function Chart({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null
  const { points, zero } = sparkline(values, 1000, 100)
  const tone = values[values.length - 1]! < 0 ? 'down' : 'up'
  return (
    <svg className={`kit-chart is-${tone}`} viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={label}>
      <polygon points={`0,${zero} ${points} 1000,${zero}`} />
      <line x1="0" x2="1000" y1={zero} y2={zero} vectorEffect="non-scaling-stroke" />
      <polyline points={points} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
