import type { PultArea, PultTab } from './pultNavigation'
import { ChallengeHubNotificationCenter } from '../Casino/components/challengeHub/ChallengeHubNotificationCenter'
import { useT } from '../../i18n/useT'

export function PultHeader({ area, tab, onSelect }: { area: PultArea; tab: PultTab; onSelect: (tab: PultTab) => void }) {
  const t = useT()
  return (
    <header className="pult-header">
      <h1>{t(area.label.de, area.label.en)}</h1>
      {area.tabs.length > 1 && (
        <nav className="pult-segment pult-tabs" aria-label={t(`Ansichten in ${area.label.de}`, `Views in ${area.label.en}`)}>
          {area.tabs.map((entry) => (
            <button key={entry.id} type="button" aria-current={entry.id === tab.id ? 'page' : undefined} onClick={() => onSelect(entry)}>{t(entry.label.de, entry.label.en)}</button>
          ))}
        </nav>
      )}
      <ChallengeHubNotificationCenter />
    </header>
  )
}
