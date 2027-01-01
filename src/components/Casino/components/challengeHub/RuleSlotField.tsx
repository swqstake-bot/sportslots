import { useDeferredValue, useId, useMemo, useState } from 'react'
import { useT } from '../../../../i18n/useT'

interface SlotEntry { slug: string; name?: string }

/** Slot nach Namen suchen; übernommen wird der Slug, auch wenn der Slot noch nicht im Katalog steht. */
export function RuleSlotField({ slots, slug, disabled, onChange }: { slots: SlotEntry[]; slug: string; disabled: boolean; onChange: (slug: string) => void }) {
  const t = useT()
  const listId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const current = useMemo(() => slots.find((slot) => slot.slug.toLowerCase() === slug), [slots, slug])
  const needle = useDeferredValue(draft ?? '').trim().toLowerCase()
  const hits = useMemo(
    () => (needle ? slots.filter((slot) => `${slot.name ?? ''} ${slot.slug}`.toLowerCase().includes(needle)).slice(0, 30) : []),
    [slots, needle]
  )
  const commit = () => {
    if (draft == null) return
    const typed = draft.trim().toLowerCase()
    const exact = slots.find((slot) => String(slot.name || '').toLowerCase() === typed || slot.slug.toLowerCase() === typed)
    onChange(exact ? exact.slug.toLowerCase() : typed.replace(/\s+/g, '-'))
    setDraft(null)
  }
  return (
    <span className="kit-wide">
      <input
        type="text"
        list={listId}
        aria-label="Slot"
        aria-invalid={!!slug && !current}
        placeholder={t('Name des Slots', 'Slot name')}
        value={draft ?? current?.name ?? slug}
        disabled={disabled}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === 'Enter') commit() }}
      />
      <datalist id={listId}>{hits.map((slot) => <option key={slot.slug} value={slot.name || slot.slug} />)}</datalist>
      {slug && !current && slots.length > 0 && draft == null && <small style={{ color: 'var(--pult-down)' }}>{t('Nicht im Katalog, die Regel wird übersprungen', 'Not in the catalog, this rule is skipped')}</small>}
    </span>
  )
}
