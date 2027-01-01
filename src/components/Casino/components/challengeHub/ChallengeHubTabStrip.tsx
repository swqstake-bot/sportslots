import { memo, type KeyboardEvent } from 'react'
import { useT } from '../../../../i18n/useT'

export type HubTab = 'casino' | 'autorun' | 'archive'

export interface TabItem<Id extends string> { id: Id; label: string }

/** Reiter mit Pfeiltasten. Die Bereiche dazu heißen `<prefix>-panel-<id>`. */
export function TabStrip<Id extends string>({ items, active, onChange, label, prefix, className = 'challenge-hub-tabs' }: { items: TabItem<Id>[]; active: Id; onChange: (id: Id) => void; label: string; prefix: string; className?: string }) {
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = items.length - 1
    const next = ({ ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last } as Record<string, number>)[event.key]
    if (next === undefined) return
    event.preventDefault()
    const { id } = items[next]!
    onChange(id)
    document.getElementById(`${prefix}-tab-${id}`)?.focus()
  }
  return (
    <div className={className} role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <button
          key={item.id}
          id={`${prefix}-tab-${item.id}`}
          type="button"
          role="tab"
          aria-selected={active === item.id}
          aria-controls={`${prefix}-panel-${item.id}`}
          tabIndex={active === item.id ? 0 : -1}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => onKeyDown(event, index)}
          className={className === 'challenge-hub-tabs' ? `challenge-hub-tab ${active === item.id ? 'is-active' : ''}`.trim() : undefined}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export const ChallengeHubTabStrip = memo(function ChallengeHubTabStrip({ tab, onTabChange }: { tab: HubTab; onTabChange: (tab: HubTab) => void }) {
  const t = useT()
  const items: TabItem<HubTab>[] = [
    { id: 'casino', label: 'Challenges' },
    { id: 'autorun', label: t('Guthaben-Regeln', 'Balance rules') },
    { id: 'archive', label: t('Verlauf', 'History') },
  ]
  return <TabStrip items={items} active={tab} onChange={onTabChange} label={t('Ansichten der Jagd', 'Hunt views')} prefix="hub" />
})
