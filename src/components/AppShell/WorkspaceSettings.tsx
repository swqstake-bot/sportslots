import { useEffect, useState } from 'react'
import { ThemeAccentButton } from './ThemeAccentButton'
import { useUiStore } from '../../store/uiStore'
import { useStakeSiteStore } from '../../store/stakeSiteStore'
import { migrateLegacyWonBetsBeforeReset } from '../../store/wonBetsCache'
import { MirrorSelect } from './MirrorSelect'
import { PultLanguageSwitch, PultThemeSwitch } from '../Pult/PultThemeSwitch'
import { AiSettingsSection } from '../AI/AiSettingsSection'
import type { WorkspaceDestination } from './workspaceNavigation'
import { useT } from '../../i18n/useT'

interface WorkspaceSettingsProps {
  onNavigate: (destination: WorkspaceDestination) => void
  onLogin: (site?: 'com' | 'eu') => void
  onSessionRevalidate: () => void
  onRefresh: () => void
}

export function WorkspaceSettings({ onNavigate, onLogin, onSessionRevalidate, onRefresh }: WorkspaceSettingsProps) {
  const t = useT()
  const density = useUiStore(s => s.workspaceDensity)
  const setDensity = useUiStore(s => s.setWorkspaceDensity)
  const shell = useUiStore(s => s.shell)
  const setShell = useUiStore(s => s.setShell)
  const startPage = useUiStore(s => s.startPage)
  const setStartPage = useUiStore(s => s.setStartPage)
  const showToast = useUiStore(s => s.showToast)
  const preferredSite = useStakeSiteStore(s => s.preferredSite)
  const [version, setVersion] = useState('')
  const [resetting, setResetting] = useState(false)

  useEffect(() => {
    let cancelled = false
    void window.electronAPI?.getAppVersion?.().then(value => { if (!cancelled) setVersion(value) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  const deleteCache = async () => {
    const api = window.electronAPI
    if (!api?.deleteCacheAndRelaunch) {
      showToast(t('Das Zurücksetzen gibt es nur in der Desktop-App.', 'Cache reset is available in the desktop app.'), 'info')
      return
    }
    if (!window.confirm(t('Cache und Anmeldedaten löschen und neu starten?\n\nStake-Cookies, lokale Einstellungen und die Telegram-Sitzung werden gelöscht. Laufende Bots werden beendet. Sichere vorher, was du noch brauchst.', 'Clear cache and sign-in data, then restart?\n\nThis removes Stake cookies, local settings and the Telegram session. Running sessions will be interrupted. Export anything you need before continuing.'))) return
    setResetting(true)
    try {
      await migrateLegacyWonBetsBeforeReset()
      localStorage.clear()
      sessionStorage.clear()
      await api.deleteCacheAndRelaunch()
    } catch (error) {
      showToast(`${t('Zurücksetzen fehlgeschlagen', 'Cache reset failed')}: ${error instanceof Error ? error.message : t('unbekannter Fehler', 'Unknown error')}`, 'error')
    } finally {
      setResetting(false)
    }
  }

  return <div className="workspace-settings">
    {shell === 'classic' && <div className="workspace-page-intro"><span className="workspace-eyebrow">Make it yours</span><h2>Settings</h2><p>Connections, appearance and tools, together in one place.</p></div>}
    <section className="workspace-settings-section" aria-labelledby="settings-connection">
      <div className="workspace-settings-description"><h3 id="settings-connection">{t('Konto und Verbindung', 'Account & connection')}</h3><p>{t(`Stake.${preferredSite} ist ausgewählt. Konto und Region wechselst du unten links.`, shell === 'pult' ? `Stake.${preferredSite} is selected. Switch accounts or regions at the bottom left.` : `Stake.${preferredSite} is selected. Use the platform menu in the header to switch accounts or regions.`)}</p></div>
      <div className="workspace-settings-controls"><div className="workspace-setting-row"><div><strong>Stake.{preferredSite}</strong><p>{preferredSite === 'eu' ? t('Casino mit GC und SC. Sport gibt es auf dieser Plattform nicht.', 'Casino with GC / SC currencies. Sports is not available on this platform.') : t('Casino, Sport und Promotions.', 'Casino, Sports and promotions.')}</p></div><button type="button" className="workspace-button" onClick={() => onLogin(preferredSite)}>{t('Anmeldung öffnen', 'Open sign-in')}</button></div>{preferredSite === 'com' && <div className="workspace-setting-row"><div><strong>{t('Mirror-Domain', 'Mirror domain')}</strong><p>{t('Domain für Anmeldung, API und Live-Daten. Jede Domain hat ihre eigene Sitzung.', 'Domain used for sign-in, API and WebSocket traffic. Each domain keeps its own session.')}</p></div><MirrorSelect onChanged={state => { if (!state.valid) onLogin('com'); else onSessionRevalidate() }} /></div>}<div className="workspace-setting-row"><div><strong>{t('Verbindungsstatus', 'Connection status')}</strong><p>{t('Aktuelle Sitzung prüfen oder Kontostände neu laden.', 'Validate the current session or refresh account balances.')}</p></div><div className="workspace-button-row"><button type="button" className="workspace-button" onClick={onSessionRevalidate}>{t('Verbindung prüfen', 'Check connection')}</button><button type="button" className="workspace-button" onClick={onRefresh}>{t('Kontostände laden', 'Refresh balances')}</button></div></div></div>
    </section>
    <section className="workspace-settings-section" aria-labelledby="settings-appearance">
      <div className="workspace-settings-description"><h3 id="settings-appearance">{t('Aussehen', 'Appearance')}</h3><p>{t('Sprache, Farben und Platzbedarf.', 'Keep the workspace comfortable at your preferred window size.')}</p></div>
      <div className="workspace-settings-controls">
        <div className="workspace-setting-row"><div><strong>{t('Oberfläche', 'Layout')}</strong><p>{t('Neu: fünf feste Bereiche, Kacheln für Slots und unten die Leiste mit allem, was läuft. Der Wechsel stoppt keine Bots.', 'New: five fixed areas, slot tiles and a bar at the bottom with everything that is running. Switching does not stop any bots.')}</p></div><div className="workspace-button-row" role="group" aria-label={t('Oberfläche', 'Layout')}><button type="button" className={`workspace-button${shell === 'pult' ? ' is-primary' : ''}`} aria-pressed={shell === 'pult'} onClick={() => setShell('pult')}>{t('Neu', 'New')}</button><button type="button" className={`workspace-button${shell === 'classic' ? ' is-primary' : ''}`} aria-pressed={shell === 'classic'} onClick={() => setShell('classic')}>{t('Bisherige', 'Previous')}</button></div></div>
        {shell === 'pult' && <div className="workspace-setting-row"><div><strong>{t('Sprache', 'Language')}</strong><p>{t('Gilt sofort für alle Seiten.', 'Applies to all pages right away.')}</p></div><PultLanguageSwitch /></div>}
        {shell === 'pult' ? <div className="workspace-setting-row"><div><strong>{t('Hell oder Dunkel', 'Light or dark')}</strong><p>{t('Gilt für alle Seiten.', 'Applies to every page.')}</p></div><PultThemeSwitch /></div> : <div className="workspace-setting-row"><div><strong>Accent & brightness</strong><p>Your existing colors, presets and brightness controls.</p></div><ThemeAccentButton /></div>}
        <label className="workspace-setting-row"><span><strong>{t('Abstände', 'Display density')}</strong><span className="workspace-setting-help">{t('Luftig oder kompakt.', 'Comfortable spacing or a compact workspace.')}</span></span><select value={density} onChange={event => setDensity(event.target.value === 'compact' ? 'compact' : 'comfortable')}><option value="comfortable">{t('Luftig', 'Comfortable')}</option><option value="compact">{t('Kompakt', 'Compact')}</option></select></label>
        <label className="workspace-setting-row"><span><strong>{t('Startseite', 'Start page')}</strong><span className="workspace-setting-help">{t('Gilt ab dem nächsten Start.', 'Applied the next time you open the app.')}</span></span><select value={startPage} onChange={event => setStartPage(event.target.value === 'overview' ? 'overview' : 'last')}><option value="last">{t('Zuletzt offene Seite', 'Last workspace')}</option><option value="overview">{t('Konto', 'Overview')}</option></select></label>
      </div>
    </section>
    <AiSettingsSection />
    <section className="workspace-settings-section" aria-labelledby="settings-data">
      <div className="workspace-settings-description"><h3 id="settings-data">{t('Diagnose', 'Diagnostics')}</h3><p>{t('Die technischen Werkzeuge fürs Casino.', 'The technical tools for Casino.')}</p></div>
      <div className="workspace-settings-controls"><div className="workspace-setting-row"><div><strong>{t('Casino-Diagnose', 'Casino diagnostics')}</strong><p>{t('API-Details, Protokolle und Werkzeuge zur Fehlersuche.', 'API details, logs and existing troubleshooting tools.')}</p></div><button type="button" className="workspace-button" onClick={() => onNavigate({ view: 'casino', casinoMode: 'logs' })}>{t('Diagnose öffnen', 'Open diagnostics')}</button></div></div>
    </section>
    <section className="workspace-settings-section workspace-settings-reset" aria-labelledby="settings-reset"><div className="workspace-settings-description"><h3 id="settings-reset">{t('Lokale Daten zurücksetzen', 'Reset local data')}</h3><p>{t('Nur nötig, wenn Anmeldung oder Cache dauerhaft Probleme machen.', 'Only needed when troubleshooting persistent sign-in or cache problems.')}</p></div><div className="workspace-setting-row"><div><strong>{t('Cache und Anmeldedaten löschen', 'Clear cache & sign-in data')}</strong><p>{t('Löscht lokale Einstellungen, Stake-Cookies und die Telegram-Sitzung und startet die App neu.', 'Removes local settings, Stake cookies and the Telegram session, then restarts the app.')}</p></div><button type="button" className="workspace-button is-danger" onClick={() => void deleteCache()} disabled={resetting}>{resetting ? t('Startet neu…', 'Restarting…') : t('Löschen und neu starten', 'Clear cache & restart')}</button></div></section>
    <footer className="workspace-settings-footer">swqbot{version ? ` · Version ${version}` : ''}</footer>
  </div>
}
