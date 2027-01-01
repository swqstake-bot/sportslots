import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { PROVIDERS, supportsMultiCurrencySameSlot } from '../Casino/constants/providers'
import { SlotCatalogReloadBar } from '../Casino/components/SlotCatalogReloadBar'
import { loadRecentSlots, pushRecentSlot } from '../Casino/utils/slotDiscoveryPreferences'
import { useT } from '../../i18n/useT'
import { formatCount } from './pultFormat'

const SHOWN_MAX = 40

interface SlotEntry {
  slug: string
  name?: string
  providerId?: string
  providerName?: string
  thumbnailUrl?: string
}

interface PultAddSlotProps {
  slots: SlotEntry[]
  loading: boolean
  favorites: string[]
  selectedSlugs: string[]
  onAdd: (slug: string, source?: string | null, target?: string | null, blocked?: boolean) => void
  onToggleFavorite: (slug: string) => void
  onClose: () => void
}

function providerLabel(slot: SlotEntry): string {
  const meta = (PROVIDERS as Record<string, { name?: string }>)[String(slot.providerId || '')]
  return meta?.name || slot.providerName || slot.providerId || ''
}

export function PultAddSlot({ slots, loading, favorites, selectedSlugs, onAdd, onToggleFavorite, onClose }: PultAddSlotProps) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState('')
  const [recent] = useState<string[]>(() => loadRecentSlots())
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const providers = useMemo(() => {
    const labels = new Map<string, string>()
    for (const slot of slots) if (slot.providerId && !labels.has(slot.providerId)) labels.set(slot.providerId, providerLabel(slot))
    return [...labels].sort((a, b) => a[1].localeCompare(b[1], 'de'))
  }, [slots])

  const needle = useDeferredValue(query).trim().toLowerCase()
  const favoriteSet = useMemo(() => new Set(favorites), [favorites])
  const { shown, total } = useMemo(() => {
    const recentRank = new Map(recent.map((slug, index) => [slug, index]))
    const rank = (slot: SlotEntry) => (favoriteSet.has(slot.slug) ? 0 : recentRank.has(slot.slug) ? 1 + (recentRank.get(slot.slug) ?? 0) : 1000)
    const hits = slots.filter((slot) => {
      if (provider && slot.providerId !== provider) return false
      return !needle || `${slot.name ?? ''} ${slot.slug} ${providerLabel(slot)}`.toLowerCase().includes(needle)
    })
    hits.sort((a, b) => rank(a) - rank(b) || String(a.name || a.slug).localeCompare(String(b.name || b.slug), 'de'))
    return { shown: hits.slice(0, SHOWN_MAX), total: hits.length }
  }, [slots, provider, needle, favoriteSet, recent])

  const add = (slot: SlotEntry) => {
    const blocked = selectedSlugs.includes(slot.slug) && !supportsMultiCurrencySameSlot(slot.providerId)
    if (!blocked) pushRecentSlot(slot.slug)
    onAdd(slot.slug, null, null, blocked)
  }

  return (
    <aside className="pult-add" aria-label={t('Slot hinzufügen', 'Add a slot')}>
      <div className="pult-drawer-head">
        <h2>{t('Slot hinzufügen', 'Add a slot')}</h2>
        <button type="button" className="pult-btn is-quiet" onClick={onClose}>{t('Schließen', 'Close')}</button>
      </div>
      <input ref={input} type="search" aria-label={t('Slot suchen', 'Search slots')} placeholder={t('Slot oder Anbieter suchen', 'Search slot or provider')} value={query} onChange={(event) => setQuery(event.target.value)} />
      <select aria-label={t('Anbieter', 'Provider')} value={provider} onChange={(event) => setProvider(event.target.value)}>
        <option value="">{t('Alle Anbieter', 'All providers')}</option>
        {providers.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <ul className="pult-picks">
        {shown.map((slot) => {
          const name = slot.name || slot.slug
          const count = selectedSlugs.filter((slug) => slug === slot.slug).length
          const favorite = favoriteSet.has(slot.slug)
          return (
            <li key={slot.slug}>
              <button type="button" className="pult-star" aria-pressed={favorite} aria-label={t(`${name} als Favorit`, `${name} as favourite`)} title={t('Favorit', 'Favourite')} onClick={() => onToggleFavorite(slot.slug)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l2.8 5.7 6.2.9-4.500 4.400 1.100 6.200L12 17.300 6.400 20.200l1.100-6.200L3 9.600l6.200-.9z" /></svg>
              </button>
              <div><strong>{name}</strong><span>{providerLabel(slot)}{count ? t(`, ${count}× ausgewählt`, `, ${count}× selected`) : ''}</span></div>
              <button type="button" className="pult-btn" onClick={() => add(slot)} aria-label={t(`${name} hinzufügen`, `Add ${name}`)}>{t('Hinzufügen', 'Add')}</button>
            </li>
          )
        })}
      </ul>
      {total > SHOWN_MAX && <p>{t(`${SHOWN_MAX} von ${formatCount(total)} Slots. Such nach dem Namen, um den richtigen zu finden.`, `${SHOWN_MAX} of ${formatCount(total)} slots. Search by name to find the right one.`)}</p>}
      {total === 0 && <p>{loading ? t('Slots werden geladen.', 'Loading slots.') : t('Kein Slot passt dazu. Prüf die Schreibweise oder lade die Liste neu.', 'No slot matches. Check the spelling or reload the list.')}</p>}
      <SlotCatalogReloadBar slotCount={slots.length} />
    </aside>
  )
}
