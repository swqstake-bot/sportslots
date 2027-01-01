import { memo, useEffect, useRef, useState } from 'react'
import { useT } from '../../../../i18n/useT'
import { useStakeSiteStore } from '../../../../store/stakeSiteStore'
import { useUiStore } from '../../../../store/uiStore'
import { removeWorkspaceSession } from '../../../../store/workspaceSessionStore'
import type { CasinoChallengeSelection } from '../../types'
import { startPromotionCompletionWatcher } from '../../utils/promotionCompletionWatcher'
import ForumChallengeView from '../ForumChallengeView'
import TelegramChallengeHunter from '../TelegramChallengeHunter'
import { TabStrip, type TabItem } from './ChallengeHubTabStrip'
import type { HubStatsPayload } from './hubTypes'
import { PromotionsView } from './PromotionsView'

type Tab = 'casino' | 'forum' | 'telegram'

interface PromotionsHubViewProps {
  accessToken: string
  webSlots: any[]
  onDiscoveredSlots: (added: { slug: string; name: string; providerId: string; thumbnailUrl?: string }[]) => void
  onSelectChallenge: (challenge: CasinoChallengeSelection) => void
  onHubStatsChange?: (payload: HubStatsPayload) => void
}

export const PromotionsHubView = memo(function PromotionsHubView({ accessToken, webSlots, onDiscoveredSlots, onSelectChallenge, onHubStatsChange }: PromotionsHubViewProps) {
  const t = useT()
  const site = useStakeSiteStore((s) => s.preferredSite)
  const hasForum = site !== 'eu'
  const stored = useUiStore((s) => s.promotionsHubTab)
  const setTab = useUiStore((s) => s.setPromotionsHubTab)
  const tab: Tab = stored === 'forum' && !hasForum ? 'casino' : stored
  // Telegram bleibt geladen, sonst würde ein Blick auf die Aktionen die Läufe beenden.
  const [telegramVisited, setTelegramVisited] = useState(tab === 'telegram')
  if (tab === 'telegram' && !telegramVisited) setTelegramVisited(true)
  const [thread, setThread] = useState({ url: '', nr: 0 })
  const threadRef = useRef<HTMLDivElement>(null)

  useEffect(() => startPromotionCompletionWatcher(site === 'eu' ? 'eu' : 'com'), [site])
  useEffect(() => () => removeWorkspaceSession('casino-telegram'), [])
  useEffect(() => {
    if (thread.nr) threadRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [thread])

  const tabs: TabItem<Tab>[] = [
    { id: 'casino', label: 'Stake' },
    ...(hasForum ? [{ id: 'forum' as const, label: 'Forum' }] : []),
    { id: 'telegram', label: 'Telegram' },
  ]
  const panel = (id: Tab) => ({ id: `promo-panel-${id}`, role: 'tabpanel', 'aria-labelledby': `promo-tab-${id}`, hidden: tab !== id, className: 'kit-main' })

  return (
    <div className="kit kit-main">
      <TabStrip items={tabs} active={tab} onChange={setTab} label={t('Woher die Aktionen kommen', 'Where promotions come from')} prefix="promo" className="kit-segment" />
      {tab === 'casino' && <div {...panel('casino')}><PromotionsView accessToken={accessToken} webSlots={webSlots} onSelectChallenge={onSelectChallenge} /></div>}
      {tab === 'forum' && (
        <div {...panel('forum')}>
          <PromotionsView source="forum" accessToken={accessToken} webSlots={webSlots} onSelectChallenge={onSelectChallenge} onCheckThread={(url) => setThread((prev) => ({ url, nr: prev.nr + 1 }))} />
          <div ref={threadRef}><ForumChallengeView key={thread.nr} accessToken={accessToken} webSlots={webSlots as any} startUrl={thread.url} onSelectChallenge={onSelectChallenge} /></div>
        </div>
      )}
      {telegramVisited && <div {...panel('telegram')}><TelegramChallengeHunter accessToken={accessToken} webSlots={webSlots as any} onDiscoveredSlots={onDiscoveredSlots} onHubStatsChange={onHubStatsChange} /></div>}
    </div>
  )
})
