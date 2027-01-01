/**
 * Originals Script Mode – Scripts (.js) und Profile (.json) laden & ausführen,
 * plus Script Builder (Mechaniken → Profil exportieren).
 */

import { useState, useRef, useCallback, useEffect } from 'react'
import { useWorkspaceSessionStatus } from '../../../../hooks/useWorkspaceSessionStatus'
import { hasStakeRate, missingRateMessage } from '../../../../utils/stakeRate'
import { useRunControl } from '../../../../engine/runControls'
import { Chart, Num, Row } from '../../../Pult/kit'
import { formatClock, formatFine, formatTimes } from '../../../Pult/pultFormat'
import { fetchCurrencyRates } from '../../api/stakeChallenges'
import OriginalsScriptBuilder from './scriptBuilder/OriginalsScriptBuilder'
import { runProfileJson, runScriptAsProfile, CODE_MODE_DEFAULT_INTERVAL_MS, CODE_MODE_MIN_INTERVAL_MS } from './scriptEngine/runScript'
import type { ScriptSessionStats } from './scriptEngine/scriptSessionStats'
import { isScriptDisplayableBetShareId } from './scriptEngine/scriptHouseBetIdBridge'
import { addToSeries, emptySeries, type Series } from '../../../../utils/series'
import { useCasinoBetListReset } from '../../utils/casinoBetSession'
import {
  KENO_B2B_INFINITY_WAGER_PROFILE_JSON,
  KENO_B2B_COMPLEX_TP_PROFILE_JSON,
  KENO_B2B_HIGH_10_500_PROFILE_JSON,
  KENO_HEATMAP_CYCLE_PROFILE_JSON,
} from './keno/kenoWageringProfile'
import {
  LIMBO_B2B_RANDOM_MULTI_200_PROFILE_JSON,
  LIMBO_B2B_SMART_HUNT_500_PROFILE_JSON,
} from './limbo/limboWageringProfile'
import {
  BACCARAT_HEDGE_WAGER_65K_PROFILE_JSON,
} from './baccarat/baccaratWageringProfile'
import {
  DICE_B2B_WAGER_PROFILE_JSON,
  DICE_RECOVERY_LIMBO_PROFILE_JSON,
  DICE_ROTATION_HYBRID_PROFILE_JSON,
  DICE_SELF_RECOVERY_PROFILE_JSON,
  DICE_HUNT_THEN_GRIND_PROFILE_JSON,
} from './dice/diceWageringProfile'
import SessionFacts from './workbench/SessionFacts'
import WorkbenchCurrencySelect from './workbench/WorkbenchCurrencySelect'
import { getT, useT } from '../../../../i18n/useT'

type ScriptSubTab = 'run' | 'builder'

/** Mitgelieferte Profile. */
const PRESETS = [
  { id: 'keno-20k', game: 'Keno', de: 'B2B, bis 20.000 $ Umsatz', en: 'B2B, up to $20,000 wagered', json: KENO_B2B_INFINITY_WAGER_PROFILE_JSON },
  { id: 'keno-tp', game: 'Keno', de: 'B2B mit Auszahlung, bis 20.000 $ Umsatz', en: 'B2B with cash-out, up to $20,000 wagered', json: KENO_B2B_COMPLEX_TP_PROFILE_JSON },
  { id: 'keno-500', game: 'Keno', de: 'Hohes Risiko, 50 $ auf 500 $', en: 'High risk, $50 to $500', json: KENO_B2B_HIGH_10_500_PROFILE_JSON },
  { id: 'keno-heat', game: 'Keno', de: 'Häufige Zahlen zählen und spielen', en: 'Count and play frequent numbers', json: KENO_HEATMAP_CYCLE_PROFILE_JSON },
  { id: 'limbo-200', game: 'Limbo', de: 'B2B mit Zufallsziel, 200 $ Gewinn', en: 'B2B with random target, $200 profit', json: LIMBO_B2B_RANDOM_MULTI_200_PROFILE_JSON },
  { id: 'limbo-500', game: 'Limbo', de: 'Jagd bis 15×, 500 $ Gewinn', en: 'Hunt up to 15×, $500 profit', json: LIMBO_B2B_SMART_HUNT_500_PROFILE_JSON },
  { id: 'dice-15k', game: 'Dice', de: 'B2B auf 2×, bis 15.000 $ Umsatz', en: 'B2B at 2×, up to $15,000 wagered', json: DICE_B2B_WAGER_PROFILE_JSON },
  { id: 'dice-limbo', game: 'Dice', de: 'Nach 6 Verlusten auf Limbo ausweichen', en: 'Move to Limbo after 6 losses', json: DICE_RECOVERY_LIMBO_PROFILE_JSON },
  { id: 'dice-rotation', game: 'Dice', de: 'Umsatz, Limbo und Jagd im Wechsel', en: 'Wager, Limbo and hunt in turn', json: DICE_ROTATION_HYBRID_PROFILE_JSON },
  { id: 'dice-recover', game: 'Dice', de: 'Ab 12 $ Verlust Einsatz mal 1,5', en: 'Stake times 1.5 from a $12 loss', json: DICE_SELF_RECOVERY_PROFILE_JSON },
  { id: 'dice-1000', game: 'Dice', de: 'Jagd mit 50 $, danach kleiner Umsatz', en: 'Hunt with $50, then small wagering', json: DICE_HUNT_THEN_GRIND_PROFILE_JSON },
  { id: 'baccarat-65k', game: 'Baccarat', de: 'Player und Banker je 50 $, bis 65.000 $ Umsatz', en: 'Player and Banker $50 each, up to $65,000 wagered', json: BACCARAT_HEDGE_WAGER_65K_PROFILE_JSON },
]

type BetRow = {
  betIndex: number
  game: string
  betId: string | null
  betSizeUsd: number
  payoutUsd: number
  roundProfitUsd: number
  multi: number
  b2bMulti: number
  win: boolean
}

function shortenBetId(id: string, max = 14): string {
  if (id.length <= max) return id
  return `${id.slice(0, max)}…`
}

function upsertBetRow(prev: BetRow[], row: BetRow): BetRow[] {
  const last = prev[prev.length - 1]
  if (last && last.betIndex === row.betIndex) {
    return [...prev.slice(0, -1), row]
  }
  return [...prev.slice(-29), row]
}

export default function OriginalsScriptView() {
  const t = useT()
  const [subTab, setSubTab] = useState<ScriptSubTab>('run')
  const [source, setSource] = useState('')
  const [currency, setCurrency] = useState('usdc')
  const [intervalMs, setIntervalMs] = useState(CODE_MODE_DEFAULT_INTERVAL_MS)
  const [running, setRunning] = useState(false)
  const [runCurrency, setRunCurrency] = useState<string | null>(null)
  useWorkspaceSessionStatus('originals-code', {
    source: 'originals', label: t('Originals, Code', 'Originals, code'), state: running ? 'running' : null,
    currency: runCurrency ?? currency, destination: { view: 'casino', casinoMode: 'originals' },
  })
  const [logLines, setLogLines] = useState<string[]>([])
  const [lastStats, setLastStats] = useState<ScriptSessionStats | null>(null)
  const [chart, setChart] = useState<Series>(emptySeries)
  const [betList, setBetList] = useState<BetRow[]>([])
  const [copiedBetIndex, setCopiedBetIndex] = useState<number | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  /** Zählt Start und Stopp: ein Start, der noch auf Kurse wartet, gilt nach Stopp oder Verlassen nicht mehr. */
  const runIdRef = useRef(0)
  const uiFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const executeScriptUiFlushRef = useRef<() => void>(() => {})
  const pendingUiRef = useRef<{
    stats: ScriptSessionStats | null
    bet: BetRow | null
  }>({ stats: null, bet: null })

  const addLog = useCallback((msg: string) => {
    setLogLines((prev) => [`[${formatClock()}] ${msg}`, ...prev].slice(0, 100))
  }, [])

  const executeScriptUiFlush = useCallback(() => {
    uiFlushTimerRef.current = null
    const snap = pendingUiRef.current
    pendingUiRef.current = { stats: null, bet: null }
    if (snap.stats) {
      const stats = snap.stats
      setLastStats(stats)
      setChart((prev) => addToSeries(prev, stats.profit))
    }
    if (snap.bet) {
      setBetList((prev) => upsertBetRow(prev, snap.bet!))
    }
    if (pendingUiRef.current.stats || pendingUiRef.current.bet) {
      if (uiFlushTimerRef.current == null) {
        const delay = typeof document !== 'undefined' && document.hidden ? 50 : 16
        uiFlushTimerRef.current = setTimeout(() => executeScriptUiFlushRef.current(), delay)
      }
    }
  }, [])

  useEffect(() => {
    executeScriptUiFlushRef.current = executeScriptUiFlush
  }, [executeScriptUiFlush])

  const flushScriptUi = useCallback(() => {
    if (uiFlushTimerRef.current != null) return
    const delay = typeof document !== 'undefined' && document.hidden ? 50 : 16
    uiFlushTimerRef.current = setTimeout(executeScriptUiFlush, delay)
  }, [executeScriptUiFlush])

  useEffect(() => {
    const onVisible = () => {
      if (document.hidden) return
      if (!pendingUiRef.current.stats && !pendingUiRef.current.bet) return
      if (uiFlushTimerRef.current != null) {
        clearTimeout(uiFlushTimerRef.current)
        uiFlushTimerRef.current = null
      }
      executeScriptUiFlush()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [executeScriptUiFlush])

  const handleStart = useCallback(async () => {
    const code = source.trim()
    if (!code) return
    if (stopRef.current) return
    const runId = ++runIdRef.current
    setRunning(true)
    setRunCurrency(currency)
    addLog(getT()('Wechselkurse werden geladen …', 'Loading exchange rates …'))
    let usdRates: Record<string, number> = {}
    try {
      usdRates = (await fetchCurrencyRates('')) ?? {}
    } catch {
      /* hasStakeRate entscheidet unten */
    }
    if (runIdRef.current !== runId) return
    if (!hasStakeRate(currency, usdRates)) {
      addLog(missingRateMessage(currency))
      setRunning(false)
      return
    }
    let accessToken: string | undefined
    try {
      accessToken = (await window.electronAPI?.getSessionToken?.()) ?? undefined
    } catch {
      accessToken = undefined
    }
    if (runIdRef.current !== runId) return
    if (!accessToken?.trim()) {
      addLog(getT()('Nicht bei Stake angemeldet, Wett-IDs kommen erst nach der Anmeldung.', 'Not signed in to Stake, bet IDs arrive after signing in.'))
    }
    const paceDefaults = { requestInterval: Math.max(CODE_MODE_MIN_INTERVAL_MS, Math.round(intervalMs)) }
    const callbacks = {
      onLog: addLog,
      onBetPlaced: (r: {
        error?: string
        betIndex?: number
        betId?: string | null
        game?: string
        betSizeUsd?: number
        payoutUsd?: number
        roundProfitUsd?: number
        multi?: number
        b2bMulti?: number
      }) => {
        if (r.error) addLog(r.error)
        else {
          const betSizeUsd = Number(r.betSizeUsd ?? 0)
          const payoutUsd = Number(r.payoutUsd ?? 0)
          const win = payoutUsd > 0
          const roundProfitUsd =
            r.roundProfitUsd != null
              ? Number(r.roundProfitUsd)
              : payoutUsd - betSizeUsd
          const multi =
            r.multi != null && Number.isFinite(Number(r.multi)) && Number(r.multi) > 0
              ? Number(r.multi)
              : win && betSizeUsd > 0
                ? payoutUsd / betSizeUsd
                : 0
          const b2bMulti = win ? Number(r.b2bMulti ?? 0) : 0
          pendingUiRef.current.bet = {
            betIndex: Number(r.betIndex ?? 0),
            game: (r.game || '—').toUpperCase(),
            betId: r.betId ?? null,
            betSizeUsd,
            payoutUsd,
            roundProfitUsd,
            multi,
            b2bMulti,
            win,
          }
          flushScriptUi()
        }
      },
      onStats: (stats: ScriptSessionStats) => {
        pendingUiRef.current.stats = stats
        flushScriptUi()
      },
      onStopped: () => {
        if (runIdRef.current !== runId) return
        stopRef.current = null
        setRunning(false)
      },
      onSeedReset: () => {},
      onBetShareId: (betIndex: number, betId: string) => {
        setBetList((prev) =>
          prev.map((row) => (row.betIndex === betIndex ? { ...row, betId } : row))
        )
      },
    }
    const isProfile = code.startsWith('{')
    const stop = (isProfile ? runProfileJson : runScriptAsProfile)(code, currency, callbacks, usdRates, accessToken, paceDefaults)
    if (!stop) {
      setRunning(false)
      return
    }
    stopRef.current = stop
    setChart(emptySeries())
    setLastStats(null)
    setBetList([])
    addLog(getT()('Gestartet, Einsätze in Dollar.', 'Started, stakes in dollars.'))
  }, [source, currency, intervalMs, addLog, flushScriptUi])

  const handleStop = useCallback(() => {
    runIdRef.current += 1
    stopRef.current?.()
    stopRef.current = null
    setRunning(false)
    addLog(getT()('Gestoppt.', 'Stopped.'))
  }, [addLog])
  useRunControl('originals-code', handleStop, lastStats?.profit, undefined, lastStats?.totalWagered ?? null)

  const clearScriptRunSession = useCallback(() => {
    runIdRef.current += 1
    if (stopRef.current) {
      stopRef.current()
      stopRef.current = null
    }
    if (uiFlushTimerRef.current != null) {
      clearTimeout(uiFlushTimerRef.current)
      uiFlushTimerRef.current = null
    }
    pendingUiRef.current = { stats: null, bet: null }
    setRunning(false)
    setBetList([])
    setChart(emptySeries())
    setLastStats(null)
    setCopiedBetIndex(null)
  }, [])

  useCasinoBetListReset(clearScriptRunSession)

  const handleResetStats = useCallback(() => {
    setChart(emptySeries())
    setLastStats(null)
    setBetList([])
    setCopiedBetIndex(null)
    addLog(getT()('Statistik zurückgesetzt.', 'Statistics reset.'))
  }, [addLog])

  const copyBetId = useCallback((betId: string, betIndex: number) => {
    void navigator.clipboard.writeText(betId).catch(() => {})
    setCopiedBetIndex(betIndex)
    window.setTimeout(() => setCopiedBetIndex((cur) => (cur === betIndex ? null : cur)), 2000)
  }, [])

  const loadPreset = (id: string) => {
    const preset = PRESETS.find((entry) => entry.id === id)
    if (!preset) return
    setSource(preset.json)
    addLog(getT()(`Vorlage übernommen: ${preset.game}, ${preset.de}`, `Preset loaded: ${preset.game}, ${preset.en}`))
  }
  const games = [...new Set(PRESETS.map((preset) => preset.game))]

  return (
    <div className="kit kit-main">
      <div className="kit-segment" role="group" aria-label={t('Code-Modus', 'Code mode')}>
        <button type="button" aria-pressed={subTab === 'run'} onClick={() => setSubTab('run')}>{t('Profil ausführen', 'Run a profile')}</button>
        <button type="button" aria-pressed={subTab === 'builder'} onClick={() => setSubTab('builder')}>{t('Profil zusammenstellen', 'Build a profile')}</button>
      </div>

      <div className="kit-split" hidden={subTab !== 'run'}>
        <div className="kit-main">
          <section className="kit-panel">
            <div className="kit-head">
              <h2>{t('Profil oder Skript', 'Profile or script')}</h2>
              <select
                aria-label={t('Vorlage laden', 'Load a preset')}
                value=""
                disabled={running}
                onChange={(event) => loadPreset(event.target.value)}
              >
                <option value="">{t('Vorlage laden …', 'Load a preset …')}</option>
                {games.map((game) => (
                  <optgroup key={game} label={game}>
                    {PRESETS.filter((preset) => preset.game === game).map((preset) => (
                      <option key={preset.id} value={preset.id}>{t(preset.de, preset.en)}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <textarea
              className="kit-code"
              aria-label={t('Profil oder Skript', 'Profile or script')}
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder={t('Füg ein Profil (.json) oder ein Skript (.js) ein, oder lade eine Vorlage.', 'Paste a profile (.json) or a script (.js), or load a preset.')}
              rows={12}
              spellCheck={false}
            />
            <p className="kit-note">{t('Alle Beträge darin sind Dollar. Aus einem Skript werden Spiel, Einsatz und Regeln gelesen, anderer Code wird nicht ausgeführt.', 'All amounts in it are dollars. From a script the bot reads game, stake and rules, other code is not run.')}</p>
          </section>

          {lastStats && (
            <section className="kit-panel">
              <div className="kit-head">
                <h2>{t('Verlauf', 'History')}</h2>
                <button type="button" className="pult-btn is-quiet" onClick={handleResetStats} disabled={running}>{t('Leeren', 'Clear')}</button>
              </div>
              <SessionFacts stats={lastStats} />
              <Chart values={chart.values} label={t('Ergebnis im Verlauf', 'Result over time')} />
            </section>
          )}

          <section className="kit-panel">
            <div className="kit-head"><h2>{t('Letzte 30 Einsätze', 'Last 30 bets')}</h2></div>
            {betList.length === 0 ? <p className="kit-note">{t('Noch keine Einsätze.', 'No bets yet.')}</p> : (
              <div className="kit-scroll" style={{ maxHeight: 320 }}>
                <table className="kit-table">
                  <thead>
                    <tr>
                      <th>{t('Spiel', 'Game')}</th>
                      <th className="is-left">{t('Wett-ID', 'Bet ID')}</th>
                      <th>{t('Einsatz ($)', 'Stake ($)')}</th>
                      <th>{t('Multiplikator', 'Multiplier')}</th>
                      <th>{t('Kette', 'Chain')}</th>
                      <th>{t('Ergebnis ($)', 'Result ($)')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...betList].reverse().map((b, i) => (
                      <tr key={`${b.betIndex}-${i}`}>
                        <td>{b.game}</td>
                        <td className="is-left">
                          {b.betId && isScriptDisplayableBetShareId(b.betId) ? (
                            <button type="button" className="kit-link" title={t(`Wett-ID kopieren (${b.betId})`, `Copy bet ID (${b.betId})`)} onClick={() => copyBetId(b.betId!, b.betIndex)}>
                              {copiedBetIndex === b.betIndex ? t('Kopiert', 'Copied') : shortenBetId(b.betId, 18)}
                            </button>
                          ) : '—'}
                        </td>
                        <td>{formatFine(b.betSizeUsd)}</td>
                        <td>{b.win ? formatTimes(b.multi) : '0×'}</td>
                        <td>{b.b2bMulti > 1.001 ? formatTimes(b.b2bMulti) : '—'}</td>
                        <td className={`pult-net is-${b.roundProfitUsd >= 0 ? 'up' : 'down'}`}>{b.roundProfitUsd >= 0 ? '+' : ''}{formatFine(b.roundProfitUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="kit-panel kit-side pult-settings">
          <div className="kit-go">
            {running
              ? <button type="button" className="pult-btn is-hot" onClick={handleStop}>{t('Stoppen', 'Stop')}</button>
              : <button type="button" className="pult-btn is-primary" onClick={() => void handleStart()} disabled={!source.trim()}>{t('Starten', 'Start')}</button>}
          </div>
          <section>
          <div className="kit-wide"><WorkbenchCurrencySelect value={currency} onChange={setCurrency} showBalances disabled={running} /></div>
          <Row label={t('Abstand', 'Interval')} unit="ms" title={t('Zeit von Start zu Start. Standard 110 ms (etwa 9 pro Sekunde), mindestens 70 ms.', 'Time from start to start. Default 110 ms (about 9 per second), at least 70 ms.')}>
            <Num of={[intervalMs, setIntervalMs]} min={CODE_MODE_MIN_INTERVAL_MS} step={10} label={t('Abstand (ms)', 'Interval (ms)')} disabled={running} />
          </Row>
          </section>
          {logLines.length > 0 && (
            <details open>
              <summary>{t('Protokoll', 'Log')}</summary>
              <pre className="kit-log kit-scroll">{logLines.join('\n')}</pre>
            </details>
          )}
        </aside>
      </div>

      <div hidden={subTab !== 'builder'}>
        <OriginalsScriptBuilder onUse={(json) => { setSource(json); setSubTab('run') }} />
      </div>
    </div>
  )
}
