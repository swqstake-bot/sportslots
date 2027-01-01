import { useDeferredValue, useMemo, useState } from 'react'
import { PROVIDERS } from '../../constants/providers'
import { SlotCatalogReloadBar } from '../SlotCatalogReloadBar'
import { deleteSlotSet, loadSlotSets, saveSlotSet } from '../../utils/slotSets'
import { formatCount } from '../../../Pult/pultFormat'
import { useT } from '../../../../i18n/useT'

const SHOWN_MAX = 60

export interface HuntSlot {
  slug: string
  name?: string
  providerId?: string
  providerName?: string
}

interface HuntSlotPickerProps {
  slots: HuntSlot[]
  selected: string[]
  onChange: (slugs: string[]) => void
  favorites: string[]
  hasBonus: Set<string>
  onToggleHasBonus: (slug: string) => void
  onClearHasBonus: () => void
  onSlotSetsChanged?: () => void
  disabled: boolean
}

function providerLabel(slot: HuntSlot): string {
  const meta = (PROVIDERS as Record<string, { name?: string }>)[String(slot.providerId || '')]
  return meta?.name || slot.providerName || slot.providerId || ''
}

/** Slots für die Jagd. Die Auswahl gehört nur zur Jagd und verändert die Kacheln unter „Slots“ nicht. */
export function HuntSlotPicker({ slots, selected, onChange, favorites, hasBonus, onToggleHasBonus, onClearHasBonus, onSlotSetsChanged, disabled }: HuntSlotPickerProps) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState('')
  const [sets, setSets] = useState<Array<{ id: string; name: string; slugs: string[] }>>(() => loadSlotSets())
  const [setId, setSetId] = useState('')
  const [newName, setNewName] = useState('')

  const providers = useMemo(() => {
    const labels = new Map<string, string>()
    for (const slot of slots) if (slot.providerId && !labels.has(slot.providerId)) labels.set(slot.providerId, providerLabel(slot))
    return [...labels].sort((a, b) => a[1].localeCompare(b[1], 'de'))
  }, [slots])

  const needle = useDeferredValue(query).trim().toLowerCase()
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const { shown, total } = useMemo(() => {
    const favorite = new Set(favorites)
    const rank = (slot: HuntSlot) => (selectedSet.has(slot.slug) ? 0 : favorite.has(slot.slug) ? 1 : 2)
    const hits = slots.filter((slot) =>
      (!provider || slot.providerId === provider) && (!needle || `${slot.name ?? ''} ${slot.slug} ${providerLabel(slot)}`.toLowerCase().includes(needle)))
    hits.sort((a, b) => rank(a) - rank(b) || String(a.name || a.slug).localeCompare(String(b.name || b.slug), 'de'))
    return { shown: hits.slice(0, Math.max(SHOWN_MAX, selectedSet.size)), total: hits.length }
  }, [slots, provider, needle, favorites, selectedSet])

  const toggle = (slug: string) => onChange(selectedSet.has(slug) ? selected.filter((s) => s !== slug) : [...selected, slug])
  const filtered = Boolean(needle || provider)
  const marked = selected.filter((slug) => hasBonus.has(slug)).length

  const loadSet = (id: string) => {
    setSetId(id)
    const known = new Set(slots.map((slot) => slot.slug))
    const set = sets.find((entry) => entry.id === id)
    if (set) onChange(set.slugs.filter((slug) => known.has(slug)))
  }
  const refreshSets = () => {
    setSets(loadSlotSets())
    onSlotSetsChanged?.()
  }
  const saveSet = () => {
    const name = newName.trim()
    if (!name || !selected.length) return
    setSetId(saveSlotSet({ name, slots: selected }))
    setNewName('')
    refreshSets()
  }
  const removeSet = () => {
    if (!setId || !window.confirm(t('Diese Liste löschen?', 'Delete this list?'))) return
    deleteSlotSet(setId)
    setSetId('')
    refreshSets()
  }

  return (
    <section className="kit-panel" aria-label="Slots">
      <div className="kit-head">
        <h2>Slots<small>{t(`${formatCount(selected.length)} gewählt`, `${formatCount(selected.length)} selected`)}</small></h2>
        {marked > 0 && <button type="button" className="pult-btn is-quiet" onClick={onClearHasBonus} disabled={disabled}>{t(`${marked}× „hat Bonus“ lösen`, `Clear ${marked}× “has bonus”`)}</button>}
        {selected.length > 0 && <button type="button" className="pult-btn is-quiet" onClick={() => onChange([])} disabled={disabled}>{t('Auswahl leeren', 'Clear selection')}</button>}
      </div>

      <div className="kit-bar">
        <input type="search" aria-label={t('Slot suchen', 'Search slots')} placeholder={t('Slot oder Anbieter suchen', 'Search slot or provider')} value={query} onChange={(event) => setQuery(event.target.value)} />
        <select aria-label={t('Anbieter', 'Provider')} value={provider} onChange={(event) => setProvider(event.target.value)}>
          <option value="">{t('Alle Anbieter', 'All providers')}</option>
          {providers.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {filtered && total > 0 && total <= SHOWN_MAX && (
          <button type="button" className="pult-btn" disabled={disabled} onClick={() => onChange([...new Set([...selected, ...shown.map((slot) => slot.slug)])])}>
            {t(`Alle ${total} wählen`, `Select all ${total}`)}
          </button>
        )}
      </div>

      <ul className="kit-picks">
        {shown.map((slot) => {
          const on = selectedSet.has(slot.slug)
          const bonus = hasBonus.has(slot.slug)
          return (
            <li key={slot.slug} className={disabled ? 'is-off' : undefined}>
              <label>
                <input type="checkbox" checked={on} disabled={disabled} onChange={() => toggle(slot.slug)} />
                <span>
                  <strong>{slot.name || slot.slug}</strong>
                  <small>{providerLabel(slot)}</small>
                </span>
              </label>
              {bonus && <button type="button" className="pult-copy" disabled={disabled} onClick={() => onToggleHasBonus(slot.slug)} title={t('Die Jagd überspringt diesen Slot. Klicken, um die Markierung zu lösen.', 'The hunt skips this slot. Click to clear the mark.')}>{t('hat Bonus', 'has bonus')}</button>}
            </li>
          )
        })}
      </ul>
      {total === 0 && <p className="kit-note">{slots.length ? t('Kein Slot passt dazu. Prüf die Schreibweise oder lade die Liste neu.', 'No slot matches. Check the spelling or reload the list.') : t('Slots werden geladen.', 'Loading slots.')}</p>}
      {total > shown.length && <p className="kit-note" style={{ marginTop: 10 }}>{t(`${shown.length} von ${formatCount(total)} Slots. Such nach dem Namen, um den richtigen zu finden.`, `${shown.length} of ${formatCount(total)} slots. Search by name to find the right one.`)}</p>}

      <details style={{ marginTop: 14 }}>
        <summary>{t('Gespeicherte Listen und Katalog', 'Saved lists and catalog')}</summary>
        <div className="kit-bar" style={{ marginTop: 10 }}>
          <select aria-label={t('Liste laden', 'Load list')} value={setId} disabled={disabled} onChange={(event) => loadSet(event.target.value)}>
            <option value="">{t('Liste laden', 'Load list')}</option>
            {sets.map((set) => <option key={set.id} value={set.id}>{set.name} ({set.slugs.length})</option>)}
          </select>
          {setId && <button type="button" className="pult-btn is-quiet" disabled={disabled} onClick={removeSet}>{t('Liste löschen', 'Delete list')}</button>}
          <input type="text" aria-label={t('Name der neuen Liste', 'Name of the new list')} placeholder={t('Name für die Auswahl', 'Name for the selection')} value={newName} onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') saveSet() }} />
          <button type="button" className="pult-btn" disabled={!newName.trim() || !selected.length} onClick={saveSet}>{t('Auswahl speichern', 'Save selection')}</button>
        </div>
        <SlotCatalogReloadBar slotCount={slots.length} />
      </details>
    </section>
  )
}
