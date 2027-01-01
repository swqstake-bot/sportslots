import { memo, useMemo } from 'react'
import { stopRun, stopRuns, useRunInfoStore } from '../../engine/runControls'
import { useWorkspaceSessions } from '../../hooks/useWorkspaceSessions'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useCopyBetStore } from '../../store/copyBetStore'
import { useUiStore } from '../../store/uiStore'
import type { WorkspaceSession } from '../../store/workspaceSessionStore'
import type { WorkspaceDestination } from '../AppShell/workspaceNavigation'
import { dayKey } from '../../engine/today'
import { useResultDays } from '../../hooks/useResultDays'
import { formatNet, netTone } from './pultFormat'
import { useT } from '../../i18n/useT'

const STATE_LABELS: Record<WorkspaceSession['state'], [de: string, en: string]> = {
  running: ['Läuft', 'Running'], waiting: ['Wartet', 'Waiting'], paused: ['Pause', 'Paused'], stopped: ['Gestoppt', 'Stopped'], error: ['Fehler', 'Error'],
}

/** Sport läuft über eigene Stores, alle anderen Bots melden ihren Stopp bei runControls. */
function stopSession(id: string): boolean {
  if (id === 'sports-autobet') {
    useAutoBetStore.getState().stop()
    return true
  }
  if (id === 'sports-copy') {
    useCopyBetStore.getState().stop()
    return true
  }
  return stopRun(id)
}

const PultRunChip = memo(function PultRunChip({ session, onOpen, onStop }: {
  session: WorkspaceSession
  onOpen: (destination: WorkspaceDestination) => void
  onStop: (session: WorkspaceSession) => void
}) {
  const t = useT()
  const net = useRunInfoStore((s) => s.netUsd[session.id])
  return (
    <div className={`pult-run is-${session.state}`} title={session.detail}>
      <button type="button" className="pult-run-open" onClick={() => onOpen(session.destination)}>
        <strong>{session.label}</strong>
        {session.state === 'running' && net != null
          ? <span className={`pult-net is-${netTone(net)}`}>{formatNet(net)}</span>
          : <span>{t(...STATE_LABELS[session.state])}</span>}
      </button>
      <button type="button" className="pult-run-stop" onClick={() => onStop(session)} aria-label={t(`${session.label} stoppen`, `Stop ${session.label}`)} title={t('Stoppen', 'Stop')}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="1.5" fill="currentColor" /></svg>
      </button>
    </div>
  )
})

function PultRunTotal({ ids }: { ids: string[] }) {
  const t = useT()
  const total = useRunInfoStore((s) => {
    let sum: number | null = null
    for (const id of ids) if (s.netUsd[id] != null) sum = (sum ?? 0) + s.netUsd[id]
    return sum
  })
  if (total === null) return null
  return (
    <div className="pult-total">
      <span>{t('Diese Läufe', 'These runs')}</span>
      <strong className={`pult-net is-${netTone(total)}`}>{formatNet(total)}</strong>
    </div>
  )
}

/** Ergebnis aller Bots seit Mitternacht, auch der schon beendeten. */
function PultToday({ onOpen }: { onOpen: (destination: WorkspaceDestination) => void }) {
  const t = useT()
  const day = useResultDays().find((entry) => entry.day === dayKey())
  if (!day) return null
  return (
    <button type="button" className="pult-total is-today" title={t('Ergebnis aller Bots heute. Klick öffnet die Aufteilung.', 'Result of all bots today. Click for the breakdown.')} onClick={() => onOpen({ view: 'overview' })}>
      <span>{t('Heute', 'Today')}</span>
      <strong className={`pult-net is-${netTone(day.net)}`}>{formatNet(day.net)}</strong>
    </button>
  )
}

/** Feste Leiste unten: alle laufenden Bots aus allen Bereichen. */
export function PultDock({ onOpen }: { onOpen: (destination: WorkspaceDestination) => void }) {
  const t = useT()
  const { activeSessions: byActivity } = useWorkspaceSessions()
  // Feste Reihenfolge: sortiert nach letzter Aktivität würden die Stopp-Knöpfe unter der Maus wandern.
  const activeSessions = useMemo(() => [...byActivity].sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true }) || a.id.localeCompare(b.id)), [byActivity])
  const showToast = useUiStore((s) => s.showToast)
  const ids = useMemo(() => activeSessions.map((session) => session.id), [activeSessions])

  const stopOne = useMemo(() => (session: WorkspaceSession) => {
    if (!stopSession(session.id)) showToast(t(`${session.label} ließ sich hier nicht stoppen. Bitte auf der Seite stoppen.`, `${session.label} could not be stopped here. Please stop it on its page.`), 'error')
  }, [showToast, t])

  const stopEverything = () => {
    const failed = new Set([
      ...ids.filter((id) => id.startsWith('sports-') && !stopSession(id)),
      ...stopRuns(ids.filter((id) => !id.startsWith('sports-'))),
    ])
    if (!failed.size) {
      showToast(t('Alles wird gestoppt. Laufende Spins gehen noch zu Ende.', 'Stopping everything. Spins in progress will finish.'), 'info')
      return
    }
    const names = activeSessions.filter((session) => failed.has(session.id)).map((session) => session.label).join(', ')
    showToast(t(`Nicht gestoppt: ${names}. Bitte auf der Seite stoppen.`, `Not stopped: ${names}. Please stop them on their page.`), 'error')
  }

  return (
    <footer className="pult-dock" aria-label={t('Läuft gerade', 'Running now')}>
      <div className="pult-dock-count">
        <strong>{ids.length === 0 ? t('Nichts läuft', 'Nothing running') : ids.length === 1 ? t('1 läuft', '1 running') : t(`${ids.length} laufen`, `${ids.length} running`)}</strong>
        {ids.length === 0 && <span>{t('Gestartete Bots erscheinen hier.', 'Bots you start appear here.')}</span>}
      </div>
      <div className="pult-runs">
        {activeSessions.map((session) => <PultRunChip key={session.id} session={session} onOpen={onOpen} onStop={stopOne} />)}
      </div>
      {ids.length > 0 && <PultRunTotal ids={ids} />}
      <PultToday onOpen={onOpen} />
      {ids.length > 0 && <button type="button" className="pult-btn is-hot" onClick={stopEverything}>{t('Alles stoppen', 'Stop everything')}</button>}
    </footer>
  )
}
