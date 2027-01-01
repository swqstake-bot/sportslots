import { memo, useState } from 'react'
import AutoChallengeHunter from '../AutoChallengeHunter'
import { AutorunTab } from './AutorunTab'
import { BetArchiveTab } from './BetArchiveTab'
import type { HubStatsPayload } from './hubTypes'
import type { HubTab } from './ChallengeHubTabStrip'
import type { CasinoChallengeSelection } from '../../types'

export interface ChallengeHubTabContentProps {
  tab: HubTab
  accessToken: string
  webSlots: any[]
  onDiscoveredSlots: (added: { slug: string; name: string; providerId: string; thumbnailUrl?: string }[]) => void
  onSelectChallenge?: (challenge: CasinoChallengeSelection) => void
  onHubStatsChange: (payload: HubStatsPayload) => void
}

/** Jagd und Guthaben-Regeln bleiben geladen: ein Blick in den Verlauf darf keinen Lauf beenden. */
export const ChallengeHubTabContent = memo(function ChallengeHubTabContent({ tab, accessToken, webSlots, onDiscoveredSlots, onSelectChallenge, onHubStatsChange }: ChallengeHubTabContentProps) {
  const [rulesVisited, setRulesVisited] = useState(tab === 'autorun')
  if (tab === 'autorun' && !rulesVisited) setRulesVisited(true)
  const panel = (id: HubTab) => ({ id: `hub-panel-${id}`, role: 'tabpanel', 'aria-labelledby': `hub-tab-${id}`, className: 'min-w-0 min-h-0', hidden: tab !== id })

  return (
    <>
      <div {...panel('casino')}>
        <AutoChallengeHunter accessToken={accessToken} webSlots={webSlots as any} onDiscoveredSlots={onDiscoveredSlots} onSelectChallenge={onSelectChallenge} onHubStatsChange={onHubStatsChange} />
      </div>
      {rulesVisited && <div {...panel('autorun')}><AutorunTab accessToken={accessToken} webSlots={webSlots as { slug: string; name?: string; providerId: string }[]} onHubStatsChange={onHubStatsChange} /></div>}
      {tab === 'archive' && <div {...panel('archive')}><BetArchiveTab accessToken={accessToken} /></div>}
    </>
  )
})
