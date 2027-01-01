import { useCallback, useEffect, useState } from 'react'
import { SESSION_ONLY_HUB } from '../../../config/sessionData'
import { ensureChallengeHubSessionReset, resetChallengeHubRecentBets } from '../utils/challengeHubLiveFeed'
import { clearHubHouseBetRetryBuffer } from '../utils/challengeHubBetIdPatch'
import { clearTopEntries } from '../utils/topDomain'
import { ChallengeHubNotificationCenter } from './challengeHub/ChallengeHubNotificationCenter'
import { ChallengeHubTabStrip, type HubTab } from './challengeHub/ChallengeHubTabStrip'
import { ChallengeHubTabContent } from './challengeHub/ChallengeHubTabContent'
import type { HubStatsPayload } from './challengeHub/hubTypes'
import type { CasinoChallengeSelection } from '../types'
import { useInAppNotificationStore } from '../../../store/inAppNotificationStore'
import { useStakeSiteStore } from '../../../store/stakeSiteStore'
import { getT } from '../../../i18n/useT'
import { useUiStore } from '../../../store/uiStore'
import { startPromotionCompletionWatcher } from '../utils/promotionCompletionWatcher'

interface ChallengeHubViewProps {
  accessToken: string
  webSlots: any[]
  onDiscoveredSlots: (added: { slug: string; name: string; providerId: string; thumbnailUrl?: string }[]) => void
  onSelectChallenge: (challenge: CasinoChallengeSelection) => void
  onHubStatsChange?: (payload: HubStatsPayload) => void
}

export function ChallengeHubView({
  accessToken,
  webSlots,
  onDiscoveredSlots,
  onSelectChallenge,
  onHubStatsChange,
}: ChallengeHubViewProps) {
  const tab = useUiStore(s => s.challengeHubTab)
  const setTab = useUiStore(s => s.setChallengeHubTab)
  const preferredSite = useStakeSiteStore((s) => s.preferredSite)
  const [, setHubStatsBySource] = useState<Record<string, HubStatsPayload>>({})
  useEffect(() => {
    if (!SESSION_ONLY_HUB) return
    ensureChallengeHubSessionReset(() => {
      resetChallengeHubRecentBets()
      clearHubHouseBetRetryBuffer()
      clearTopEntries()
    })
  }, [])

  useEffect(() => startPromotionCompletionWatcher(preferredSite === 'eu' ? 'eu' : 'com'), [preferredSite])

  useEffect(() => {
    function onExternalOpenTab(ev: Event) {
      const wanted = String((ev as CustomEvent<any>)?.detail?.tab || '').toLowerCase()
      if (wanted === 'casino' || wanted === 'autorun' || wanted === 'archive') {
        setTab(wanted as HubTab)
        return
      }
      if (wanted === 'telegram' || wanted === 'forum' || wanted === 'promotions') {
        useUiStore.setState({ casinoMode: 'promotions', promotionsHubTab: wanted === 'promotions' ? 'casino' : wanted })
      }
    }
    window.addEventListener('challenge-hub-open-tab', onExternalOpenTab as EventListener)
    return () => window.removeEventListener('challenge-hub-open-tab', onExternalOpenTab as EventListener)
  }, [setTab])

  const handleHubStatsChange = useCallback((payload: HubStatsPayload) => {
    if (!payload?.source) return
    setHubStatsBySource((prev) => {
      const prevSource = prev[payload.source]
      // Guthaben-Regeln zählen hier jeden Spin, das wäre eine Meldung pro Spin.
      if (payload.source !== 'autorun' && prevSource && Number(payload.completed || 0) > Number(prevSource.completed || 0)) {
        try {
          useInAppNotificationStore.getState().push({
            source: 'challengeHub',
            kind: 'run_completed',
            title: getT()('Jagd fertig', 'Hunt finished'),
            body: getT()(`${payload.completed} insgesamt fertig`, `${payload.completed} finished in total`),
            severity: 'success',
            meta: { source: payload.source },
          })
        } catch {
          // ignore
        }
      }
      return { ...prev, [payload.source]: payload }
    })
    onHubStatsChange?.(payload)
  }, [onHubStatsChange])

  return (
    <div className="challenge-hub-root is-plain flex flex-col gap-2.5 min-h-0">
      {/* Die neue Oberfläche hat Reiter und Meldungen in ihrer Kopfzeile. */}
      <div className="challenge-hub-topbar shrink-0">
        <ChallengeHubTabStrip tab={tab} onTabChange={setTab} />
        <ChallengeHubNotificationCenter />
      </div>
      <ChallengeHubTabContent
        tab={tab}
        accessToken={accessToken}
        webSlots={webSlots}
        onDiscoveredSlots={onDiscoveredSlots}
        onSelectChallenge={onSelectChallenge}
        onHubStatsChange={handleHubStatsChange}
      />
    </div>
  )
}
