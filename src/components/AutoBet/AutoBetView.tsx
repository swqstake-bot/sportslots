import { useEffect, useState } from 'react'
import { StakeApi } from '../../api/client'
import { Queries } from '../../api/queries'
import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useCopyBetStore } from '../../store/copyBetStore'
import { useUiStore } from '../../store/uiStore'
import { useUserStore } from '../../store/userStore'
import { ActiveBetsPanel } from '../ActiveBets/ActiveBetsPanel'
import { TabStrip, type TabItem } from '../Casino/components/challengeHub/ChallengeHubTabStrip'
import { ActivityPanel } from './ActivityPanel'
import { AutoBetPage } from './AutoBetPage'
import { CopyBetPanel } from './CopyBetPanel'
import { ResultsPanel } from './ResultsPanel'

export interface Sport { name: string; slug: string }

type Tab = 'settings' | 'copy' | 'bets' | 'logs' | 'results'

/** Bereich Sport. In der neuen Oberfläche stehen die Reiter in der Kopfzeile. */
export function AutoBetView() {
  const t = useT()
  const tab = useUiStore((s) => s.sportsCenterTab)
  const setTab = useUiStore((s) => s.setSportsCenterTab)
  const openBet = useUiStore((s) => s.activeBetsPreviewBetId)
  const gameType = useAutoBetStore((s) => s.settings.gameType)
  const sportSlug = useAutoBetStore((s) => s.settings.sportSlug)
  const updateAutoBet = useAutoBetStore((s) => s.updateSettings)
  const updateCopy = useCopyBetStore((s) => s.updateSettings)
  const openCount = useUserStore((s) => s.activeBets.length)
  const [sports, setSports] = useState<Sport[]>([])

  useEffect(() => {
    let gone = false
    StakeApi.query<{ sportList?: Sport[] }>(Queries.SportListMenu, { type: gameType === 'live' ? 'live' : 'upcoming', limit: 100, offset: 0, liveRank: false, sportType: 'sport' })
      .then((response) => {
        if (!gone && response.data?.sportList) setSports(response.data.sportList)
      })
      .catch((error) => console.error('[sport] Sportarten nicht geladen', error))
    return () => {
      gone = true
    }
  }, [gameType])

  // AutoBet und Kopieren nutzen dieselbe Sportart.
  const setSport = (slug: string) => {
    updateAutoBet({ sportSlug: slug })
    updateCopy({ sportSlug: slug })
  }
  useEffect(() => {
    if (sportSlug && useCopyBetStore.getState().settings.sportSlug !== sportSlug) updateCopy({ sportSlug })
  }, [sportSlug, updateCopy])

  const tabs: TabItem<Tab>[] = [
    { id: 'settings', label: 'AutoBet' },
    { id: 'copy', label: t('Kopieren', 'Copy') },
    { id: 'bets', label: `${t('Wettscheine', 'Bet slips')}${openCount ? ` (${openCount})` : ''}` },
    { id: 'logs', label: t('Protokoll', 'Log') },
    { id: 'results', label: t('Ergebnisse', 'Results') },
  ]

  return (
    <div className="sport-page">
      <div className="kit sport-tabs"><TabStrip items={tabs} active={tab} onChange={setTab} label={t('Bereiche im Sport', 'Sports areas')} prefix="sport" className="kit-segment" /></div>
      <div id={`sport-panel-${tab}`} role="tabpanel" aria-labelledby={`sport-tab-${tab}`}>
        {tab === 'settings' && <AutoBetPage sports={sports} onSport={setSport} />}
        {tab === 'copy' && <CopyBetPanel sports={sports} onSport={setSport} />}
        {tab === 'bets' && <ActiveBetsPanel initialPreviewBetId={openBet} />}
        {tab === 'logs' && <ActivityPanel sports={sports} />}
        {tab === 'results' && <ResultsPanel />}
      </div>
    </div>
  )
}
