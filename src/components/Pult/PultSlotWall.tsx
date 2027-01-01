import { memo, useMemo, useState } from 'react'
import type { WorkbenchSessionPublish } from '../Casino/components/slots/workbench/SlotWorkbenchStatsPanel'
import { newestResults, pendingResult, resultMultiplier } from '../Casino/components/slots/workbench/slotResults'
import { entryUsdMajors } from '../Casino/utils/casinoStatsEngine'
import { formatCount, formatMulti, formatNet, formatUsd, netTone } from './pultFormat'
import { sparkline } from './sparkline'
import { useSampled } from './useSampled'
import { useT } from '../../i18n/useT'

export interface PultSlotInstance {
  id: string
  label: string
  number?: number
  providerName?: string
}

interface PultSlotWallProps {
  instances: PultSlotInstance[]
  sessionsById: Record<string, WorkbenchSessionPublish | undefined>
  /** Kachel, deren Einstellungen offen sind. */
  openId: string
  addOpen: boolean
  onStart: (id: string) => void
  onStop: (id: string) => void
  onStepBet: (id: string, direction: 1 | -1) => void
  onOpenSettings: (id: string) => void
  onRemove: (id: string) => void
  onAdd: () => void
}

const CHART_W = 300
const CHART_H = 56
const CHART_EVERY_MS = 1000

function TileChart({ bets, rates, running }: { bets: any[]; rates: Record<string, number>; running: boolean }) {
  const sampled = useSampled(bets, CHART_EVERY_MS)
  const chart = useMemo(() => {
    const ordered = [...newestResults(sampled, sampled.length)].reverse()
    const sums = [0]
    for (const bet of ordered) {
      const { betUsd, winUsd } = entryUsdMajors(bet, rates)
      sums.push(sums[sums.length - 1] + winUsd - betUsd)
    }
    return sparkline(sums, CHART_W, CHART_H)
  }, [sampled, rates])
  return (
    <svg className={`pult-tile-chart${running ? ' is-running' : ''}`} viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2={CHART_W} y1={chart.zero} y2={chart.zero} vectorEffect="non-scaling-stroke" />
      <polyline points={chart.points} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

const PultSlotTile = memo(function PultSlotTile({ instance, session, open, onStart, onStop, onStepBet, onOpenSettings, onRemove }: {
  instance: PultSlotInstance
  session: WorkbenchSessionPublish | undefined
  open: boolean
} & Pick<PultSlotWallProps, 'onStart' | 'onStop' | 'onStepBet' | 'onOpenSettings' | 'onRemove'>) {
  const t = useT()
  const [stopping, setStopping] = useState(false)
  const running = !!session?.isRunning
  const starting = !!session?.isStarting
  const busy = running || starting || !!session?.isSpinning
  if (stopping && !busy) setStopping(false)

  const bets = Array.isArray(session?.sessionBetsDeduped) ? session.sessionBetsDeduped : []
  const spins = Number(session?.stats?.spins) || 0
  const net = spins ? (Number(session?.stats?.totalWon) - Number(session?.stats?.totalWagered)) / 100 : 0
  const limit = Number(session?.autospinCount) || 0
  const count = running
    ? `${formatCount(Number(session?.autospinProgress) || 0)} / ${limit ? formatCount(limit) : '∞'} Spins`
    : `${formatCount(spins)} Spins`
  const state = stopping ? t('Stoppt nach diesem Spin', 'Stops after this spin')
    : starting ? t('Verbindet', 'Connecting')
    : running ? t('Läuft', 'Running')
    : session?.isSpinning ? t('Dreht', 'Spinning')
    : session?.error ? session.error
    : session?.hasSession ? t('Gestoppt', 'Stopped')
    : t('Bereit', 'Ready')
  const stake = session?.wantedBetUsd != null ? t(`bis ${formatUsd(session.wantedBetUsd)}`, `up to ${formatUsd(session.wantedBetUsd)}`)
    : session?.betUnset ? t('kleinster', 'lowest')
    : session?.betLabel || t('kleinster', 'lowest')
  const canStep = !busy && !!session?.canStepBet
  const stepHint = busy ? t('Der Einsatz lässt sich ändern, sobald der Slot steht.', 'You can change the stake once the slot has stopped.')
    : session?.canStepBet ? undefined
    : t('Die Einsatzstufen kommen mit der ersten Verbindung.', 'Stake levels arrive with the first connection.')
  const results = newestResults(bets, 8)
  const name = `${instance.label}${instance.number ? t(`, Nummer ${instance.number}`, `, number ${instance.number}`) : ''}`

  return (
    <article className={`pult-tile${busy ? ' is-running' : ''}${open ? ' is-open' : ''}${!busy && session?.error ? ' has-note' : ''}`} aria-label={name}>
      <div className="pult-tile-head">
        <div>
          <h2 title={instance.label}>{instance.label}</h2>
          <p title={state}>{state}</p>
        </div>
        <button type="button" className="pult-icon-btn" onClick={() => onOpenSettings(instance.id)} aria-expanded={open} aria-label={t(`Einstellungen von ${name}`, `Settings for ${name}`)} title={t('Einstellungen', 'Settings')}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 6h8M15 6h2M3 14h2M9 14h8" /><circle cx="13" cy="6" r="2" /><circle cx="7" cy="14" r="2" /></svg>
        </button>
        {!busy && (
          <button type="button" className="pult-icon-btn" onClick={() => onRemove(instance.id)} aria-label={t(`${name} entfernen`, `Remove ${name}`)} title={t('Kachel entfernen', 'Remove tile')}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>
        )}
      </div>
      <div className="pult-tile-net">
        <strong className={`pult-net is-${netTone(net)}`}>{formatNet(net)}</strong>
        <span>{count}</span>
      </div>
      <TileChart bets={bets} rates={session?.currencyRates ?? {}} running={busy} />
      <ol className="pult-strip" aria-label={t('Letzte Ergebnisse, neuestes zuerst', 'Latest results, newest first')}>
        {results.map((bet, index) => {
          const multi = resultMultiplier(bet)
          const tone = pendingResult(bet) ? 'is-open' : multi != null && multi >= 10 ? 'is-big' : multi != null && multi > 1 ? 'is-win' : ''
          return <li key={`${bet?.id ?? bet?.roundId ?? 'r'}-${index}`} className={tone}>{pendingResult(bet) ? 'Bonus' : multi == null ? '…' : formatMulti(multi)}</li>
        })}
      </ol>
      <div className="pult-tile-foot">
        <div className="pult-stepper" title={stepHint}>
          <button type="button" onClick={() => onStepBet(instance.id, -1)} disabled={!canStep} aria-label={t('Einsatz kleiner', 'Lower stake')}>−</button>
          <span aria-label={t(`Einsatz ${stake}`, `Stake ${stake}`)}>{stake}</span>
          <button type="button" onClick={() => onStepBet(instance.id, 1)} disabled={!canStep} aria-label={t('Einsatz größer', 'Higher stake')}>+</button>
        </div>
        {running || starting ? (
          <button type="button" className="pult-btn is-hot" disabled={stopping} onClick={() => { setStopping(true); onStop(instance.id) }}>{t('Stoppen', 'Stop')}</button>
        ) : (
          <button type="button" className="pult-btn is-primary" disabled={busy || !session} onClick={() => onStart(instance.id)}>{spins ? t('Weiter', 'Continue') : t('Starten', 'Start')}</button>
        )}
      </div>
    </article>
  )
}, (a, b) => a.session === b.session && a.open === b.open
  && a.instance.id === b.instance.id && a.instance.label === b.instance.label && a.instance.number === b.instance.number
  && a.onStart === b.onStart && a.onStop === b.onStop && a.onStepBet === b.onStepBet
  && a.onOpenSettings === b.onOpenSettings && a.onRemove === b.onRemove)

/** Kachelwand: jeder gewählte Slot eine Kachel, laufende sind gefüllt. */
export function PultSlotWall({ instances, sessionsById, openId, addOpen, onAdd, ...actions }: PultSlotWallProps) {
  const t = useT()
  return (
    <div className="pult-wall">
      {instances.map((instance) => (
        <PultSlotTile key={instance.id} instance={instance} session={sessionsById[instance.id]} open={instance.id === openId} {...actions} />
      ))}
      <button type="button" className="pult-add-tile" onClick={onAdd} aria-expanded={addOpen}>
        <strong>{t('Slot hinzufügen', 'Add a slot')}</strong>
        <span>{t('Aus Favoriten oder Suche', 'From favourites or search')}</span>
      </button>
    </div>
  )
}
