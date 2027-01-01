import { useCallback, useEffect, useRef, useState } from 'react'
import { useStakeSiteStore } from '../../store/stakeSiteStore'
import type { AppView } from '../../store/uiStore'
import type { WorkspaceDestination } from './workspaceNavigation'
import { MirrorSelect } from './MirrorSelect'
import { getT, useT } from '../../i18n/useT'

type StakeSite = 'com' | 'eu'
type SiteStatuses = Awaited<ReturnType<Window['electronAPI']['getStakeSiteStatuses']>>

export interface ConnectionMenuProps {
  currentView: AppView
  userName?: string
  onLogin: (site?: StakeSite) => void
  onSessionRevalidate: () => void
  onSiteChanged: () => void
  onNavigate: (destination: WorkspaceDestination) => void
}

/** Plattform, Mirror und Anmeldung. Wird von beiden Oberflächen benutzt. */
export function ConnectionMenu({ currentView, userName, onLogin, onSessionRevalidate, onSiteChanged, onNavigate }: ConnectionMenuProps) {
  const t = useT()
  const preferredSite = useStakeSiteStore(s => s.preferredSite)
  const setPreferredSite = useStakeSiteStore(s => s.setPreferredSite)
  const mirror = useStakeSiteStore(s => s.mirror)
  const showConnection = useRef<HTMLDetailsElement>(null)
  const [statuses, setStatuses] = useState<SiteStatuses | null>(null)
  const [switching, setSwitching] = useState(false)
  const [connectionError, setConnectionError] = useState('')

  const refreshStatus = useCallback(async () => {
    if (!window.electronAPI?.getStakeSiteStatuses) return
    try {
      const next = await window.electronAPI.getStakeSiteStatuses()
      setStatuses(next)
      setPreferredSite(next.preferredSite || 'com')
      setConnectionError('')
    } catch {
      setStatuses(null)
      setConnectionError(getT()('Verbindungsstatus nicht verfügbar', 'Connection status unavailable'))
    }
  }, [setPreferredSite])

  useEffect(() => {
    void refreshStatus()
    const refresh = () => { void refreshStatus() }
    window.addEventListener('stake-session-revalidated', refresh)
    return () => window.removeEventListener('stake-session-revalidated', refresh)
  }, [refreshStatus])

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (showConnection.current?.open && !showConnection.current.contains(event.target as Node)) showConnection.current.open = false
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && showConnection.current?.open) {
        showConnection.current.open = false
        showConnection.current.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  const switchSite = async (site: StakeSite) => {
    if (site === preferredSite || switching) return
    setSwitching(true)
    setConnectionError('')
    try {
      const result = await window.electronAPI.setStakeSite(site)
      setPreferredSite(result.preferredSite)
      setStatuses(result.statuses)
      if (result.preferredSite === 'eu' && currentView === 'sports') onNavigate({ view: 'casino', casinoMode: 'play' })
      if (!result.status?.valid) onLogin(site)
      else onSiteChanged()
      if (showConnection.current) showConnection.current.open = false
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : t('Plattform ließ sich nicht wechseln', 'Could not switch platform'))
    } finally {
      setSwitching(false)
    }
  }

  const valid = statuses?.[preferredSite]?.valid
  const siteLabel = preferredSite === 'com' && mirror !== 'auto' ? mirror : `Stake.${preferredSite}`
  const connectionLabel = connectionError ? t('Status unbekannt', 'Status unavailable') : statuses ? (valid ? t('Verbunden', 'Connected') : t('Anmeldung nötig', 'Sign in required')) : t('Verbindung wird geprüft', 'Checking connection')

  return (
    <details className="workspace-connection" ref={showConnection}>
      <summary className="workspace-connection-trigger" aria-label={`${siteLabel}: ${connectionLabel}. ${t('Verbindung öffnen', 'Connection options')}`}>
        <span className={`workspace-status-dot ${valid ? 'is-connected' : ''}`} aria-hidden="true" />
        <span>{siteLabel}</span><span className="workspace-connection-label">{connectionLabel}</span>
        <span aria-hidden="true">⌄</span>
      </summary>
      <div className="workspace-connection-menu">
        <div className="workspace-section-heading"><strong>{t('Plattform und Verbindung', 'Platform & connection')}</strong><span className="workspace-muted">{userName || t('Kein Konto verbunden', 'No account connected')}</span></div>
        <div className="workspace-platforms" role="group" aria-label={t('Stake-Plattform', 'Stake platform')}>
          {(['com', 'eu'] as const).map(site => <button type="button" key={site} aria-pressed={site === preferredSite} disabled={switching} onClick={() => void switchSite(site)}><span>Stake.{site}</span><small>{statuses ? (statuses[site]?.valid ? t('Verbunden', 'Connected') : t('Anmeldung nötig', 'Sign in required')) : t('Nicht geprüft', 'Not checked')}</small></button>)}
        </div>
        {preferredSite === 'com' && (
          <MirrorSelect onChanged={state => {
            void refreshStatus()
            if (!state.valid) onLogin('com')
            else onSiteChanged()
          }} />
        )}
        {connectionError && <p className="workspace-inline-error" role="alert">{connectionError}</p>}
        {!valid && <button type="button" className="workspace-button is-primary" onClick={() => onLogin(preferredSite)}>{t(`Bei Stake.${preferredSite} anmelden`, `Sign in to Stake.${preferredSite}`)}</button>}
        <button type="button" className="workspace-button" onClick={async () => { await onSessionRevalidate(); void refreshStatus() }}>{t('Verbindung prüfen', 'Check connection')}</button>
        <button type="button" className="workspace-text-button" onClick={() => { if (showConnection.current) showConnection.current.open = false; onNavigate({ view: 'settings' }) }}>{t('Verbindungseinstellungen', 'Connection settings →')}</button>
      </div>
    </details>
  )
}
