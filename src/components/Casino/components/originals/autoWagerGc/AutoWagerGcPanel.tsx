/**
 * EU-only Auto Wager GC panel — claim top-up (1000 GC) + Dice gold loop.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useWorkspaceSessionStatus } from '../../../../../hooks/useWorkspaceSessionStatus'
import { useRunControl } from '../../../../../engine/runControls'
import { Fact, Num, Row } from '../../../../Pult/kit'
import { formatClock, formatCount, formatFine } from '../../../../Pult/pultFormat'
import { useStakeSiteStore } from '../../../../../store/stakeSiteStore'
import { useUserStore } from '../../../../../store/userStore'
import {
  AUTO_WAGER_GC_DEFAULTS,
  runAutoWagerGc,
  type AutoWagerGcPhase,
  type AutoWagerGcStats,
} from './runAutoWagerGc'
import { getT, useT } from '../../../../../i18n/useT'

function formatPhase(phase: AutoWagerGcPhase, detail?: string): string {
  const t = getT()
  const names: Partial<Record<AutoWagerGcPhase, string>> = {
    idle: t('Bereit', 'Ready'),
    meta: t('Guthaben wird geladen', 'Loading balance'),
    turnstile: t('Sicherheitsprüfung', 'Security check'),
    claim: t('Holt GC ab', 'Claiming GC'),
    wager: t('Spielt', 'Playing'),
    cooldown: t('Wartet', 'Waiting'),
    error: t('Fehler', 'Error'),
    stopped: t('Gestoppt', 'Stopped'),
  }
  const base = names[phase] ?? phase
  return detail ? `${base}, ${detail}` : base
}

export default function AutoWagerGcPanel() {
  const t = useT()
  const preferredSite = useStakeSiteStore((s) => s.preferredSite)
  const gold = useUserStore((s) => Number(s.balances.gold ?? 0) || 0)
  const [betGold, setBetGold] = useState(String(AUTO_WAGER_GC_DEFAULTS.betGold))
  const [targetMultiplier, setTargetMultiplier] = useState(
    String(AUTO_WAGER_GC_DEFAULTS.targetMultiplier)
  )
  const [paceMs, setPaceMs] = useState(String(AUTO_WAGER_GC_DEFAULTS.paceMs))
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState<AutoWagerGcPhase>('idle')
  const [phaseDetail, setPhaseDetail] = useState('')
  const [error, setError] = useState('')
  useWorkspaceSessionStatus('originals-gc-wager', {
    source: 'originals', label: 'Dice · Auto Wager GC',
    state: running ? (phase === 'cooldown' ? 'waiting' : 'running') : error ? 'error' : null,
    currency: 'gold', destination: { view: 'casino', casinoMode: 'originals' },
  })
  const [logLines, setLogLines] = useState<string[]>([])
  const [stats, setStats] = useState<AutoWagerGcStats | null>(null)
  const signalRef = useRef({ cancelled: false })

  useEffect(() => {
    return () => {
      signalRef.current.cancelled = true
    }
  }, [])

  const addLog = useCallback((msg: string) => {
    setLogLines((prev) => [`[${formatClock()}] ${msg}`, ...prev].slice(0, 80))
  }, [])

  const stop = useCallback(() => {
    signalRef.current.cancelled = true
    setRunning(false)
    setPhase('stopped')
  }, [])
  useRunControl('originals-gc-wager', stop)

  const start = useCallback(async () => {
    if (running) return
    if (preferredSite !== 'eu') {
      setError(getT()('Auto Wager GC gibt es nur auf Stake.eu. Stell unten links auf Stake.eu um.', 'Auto Wager GC is only available on Stake.eu. Switch the site first.'))
      return
    }
    setError('')
    setLogLines([])
    setStats(null)
    signalRef.current = { cancelled: false }
    setRunning(true)
    setPhase('meta')
    try {
      await runAutoWagerGc(
        {
          betGold: Number(betGold) || AUTO_WAGER_GC_DEFAULTS.betGold,
          targetMultiplier: Number(targetMultiplier) || AUTO_WAGER_GC_DEFAULTS.targetMultiplier,
          paceMs: Number(paceMs) || AUTO_WAGER_GC_DEFAULTS.paceMs,
        },
        {
          signal: signalRef.current,
          onPhase: (p, detail) => {
            setPhase(p)
            setPhaseDetail(detail || '')
          },
          onLog: addLog,
          onStats: setStats,
        }
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      addLog(getT()(`Abgebrochen: ${msg}`, `Aborted: ${msg}`))
      setPhase('error')
    } finally {
      setRunning(false)
      if (!signalRef.current.cancelled) setPhase('idle')
    }
  }, [running, preferredSite, betGold, targetMultiplier, paceMs, addLog])

  if (preferredSite !== 'eu') return null

  const num = (value: string, set: (next: string) => void) => [Number(value) || 0, (next: number) => set(String(next))] as const

  return (
    <details className="kit kit-panel kit-fold" open={running || undefined}>
      <summary>Auto Wager GC</summary>
      <p className="kit-note">{t('Spielt Dice, bis weniger als 10 GC übrig sind, holt dann 1.000 GC nach und macht weiter. Die Wartezeit gibt Stake vor.', 'Plays Dice until fewer than 10 GC are left, claims 1,000 GC and continues. Stake sets the waiting time.')}</p>
      {error && <p className="kit-alert" role="alert">{error}</p>}
      <div className="kit-bar">
        <Row label={t('Einsatz', 'Stake')} unit="GC"><Num of={num(betGold, setBetGold)} min={1} decimals label={t('Einsatz in GC', 'Stake in GC')} disabled={running} /></Row>
        <Row label={t('Multiplikator', 'Multiplier')} unit="×"><Num of={num(targetMultiplier, setTargetMultiplier)} min={1.0102} max={2} decimals label={t('Multiplikator', 'Multiplier')} disabled={running} /></Row>
        <Row label={t('Abstand', 'Interval')} unit="ms"><Num of={num(paceMs, setPaceMs)} min={50} step={25} label={t('Abstand (ms)', 'Interval (ms)')} disabled={running} /></Row>
        {running
          ? <button type="button" className="pult-btn is-hot" onClick={stop}>{t('Stoppen', 'Stop')}</button>
          : <button type="button" className="pult-btn is-primary" onClick={() => void start()}>{t('Starten', 'Start')}</button>}
      </div>
      <dl className="kit-facts">
        <Fact label="Status">{formatPhase(phase, phaseDetail)}</Fact>
        <Fact label={t('Guthaben', 'Balance')}>{formatFine(gold)} GC</Fact>
        {stats && (
          <>
            <Fact label="Spins">{stats.spins}</Fact>
            <Fact label={t('Umsatz', 'Wagered')}>{formatFine(stats.wageredGold ?? 0)} GC</Fact>
            <Fact label={t('Abgeholt', 'Claimed')}>{formatCount(stats.claimedGold)} GC</Fact>
          </>
        )}
      </dl>
      {logLines.length > 0 && <pre className="kit-log kit-scroll">{logLines.join('\n')}</pre>}
    </details>
  )
}
