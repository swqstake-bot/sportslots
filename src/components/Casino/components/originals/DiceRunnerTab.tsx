/**
 * Dice Runner — Originals dice bot (USD stake, target multi, roll over default, seed rotation, spins/s).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useWorkspaceSessionStatus } from '../../../../hooks/useWorkspaceSessionStatus'
import { hasStakeRate, missingRateMessage } from '../../../../utils/stakeRate'
import { useRunControl } from '../../../../engine/runControls'
import { fetchCurrencyRates } from '../../api/stakeChallenges'
import { Chart, Check, Fact, Num, Row } from '../../../Pult/kit'
import { addToSeries, emptySeries, type Series } from '../../../../utils/series'
import { formatClock, formatFine, formatFineUsd, formatTimes } from '../../../Pult/pultFormat'
import { runDiceRunner, type DiceRunnerConfig } from './diceRunner/runDiceRunner'
import { loadDiceRunnerConfig, saveDiceRunnerConfig } from './diceRunner/diceRunnerPersistence'
import { useCasinoBetListReset } from '../../utils/casinoBetSession'
import {
  hasSufficientBalanceForBet,
  requiredBetMajor,
  DICE_RUNNER_BALANCE_POLL_MS,
} from './diceRunner/diceRunnerBalance'
import { refreshWalletBalances, walletBalanceMajor } from '../../../../utils/walletBalance'
import WorkbenchCurrencySelect from './workbench/WorkbenchCurrencySelect'
import { getT, useT } from '../../../../i18n/useT'

interface BetRow {
  spin: number
  betUsd: number
  payoutUsd: number
  multi: number
  win: boolean
  profitUsd: number
  phase?: 'hunt' | 'moonshot'
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

export default function DiceRunnerTab() {
  const tr = useT()
  const saved = loadDiceRunnerConfig()
  const [betUsd, setBetUsd] = useState(String(saved.betUsd))
  const [targetMultiplier, setTargetMultiplier] = useState(String(saved.targetMultiplier))
  const [rollOver, setRollOver] = useState(saved.rollOver)
  const [currency, setCurrency] = useState(saved.currency)
  const [spinsPerSec, setSpinsPerSec] = useState(String(saved.spinsPerSec))
  const [seedChangeEverySpins, setSeedChangeEverySpins] = useState(String(saved.seedChangeEverySpins || ''))
  const [seedChangeOnTargetHit, setSeedChangeOnTargetHit] = useState(saved.seedChangeOnTargetHit)
  const [stopOnTargetHit, setStopOnTargetHit] = useState(saved.stopOnTargetHit)
  const [autoRerun, setAutoRerun] = useState(saved.autoRerun)
  const [twoPhaseHunt, setTwoPhaseHunt] = useState(saved.twoPhaseHunt)
  const [huntMultiplier, setHuntMultiplier] = useState(String(saved.huntMultiplier))
  const [endHuntMultiplier, setEndHuntMultiplier] = useState(String(saved.endHuntMultiplier))
  const [repeatAfterMoonshot, setRepeatAfterMoonshot] = useState(saved.repeatAfterMoonshot)
  const [vaultWins, setVaultWins] = useState(saved.vaultWins)
  const [vaultFullPayout, setVaultFullPayout] = useState(saved.vaultFullPayout)
  const [vaultMinProfitUsd, setVaultMinProfitUsd] = useState(
    saved.vaultMinProfitUsd > 0 ? String(saved.vaultMinProfitUsd) : ''
  )
  const [vaultPercent, setVaultPercent] = useState(saved.vaultPercent)
  const [running, setRunning] = useState(false)
  const [waitingForBalance, setWaitingForBalance] = useState(false)
  const [error, setError] = useState('')
  useWorkspaceSessionStatus('originals-dice-runner', {
    source: 'originals', label: 'Dice Runner',
    state: waitingForBalance ? 'waiting' : running ? 'running' : error ? 'error' : null,
    currency, destination: { view: 'casino', casinoMode: 'originals' },
  })
  const [logLines, setLogLines] = useState<string[]>([])
  const [betList, setBetList] = useState<BetRow[]>([])
  const [stats, setStats] = useState<{
    spins: number
    wageredUsd: number
    profitUsd: number
    betsPerSec: number
    lastMulti: number
    vaultedUsd: number
  } | null>(null)
  const [chart, setChart] = useState<Series>(emptySeries)
  const signalRef = useRef({ cancelled: false })
  const manualStopRef = useRef(false)
  /** Kennung des aktuellen Laufs: ein beendeter Lauf darf den neuen nicht mehr anfassen. */
  const runIdRef = useRef(0)
  const sessionSpinRef = useRef(0)

  useEffect(() => {
    const t = window.setTimeout(() => {
      saveDiceRunnerConfig({
        betUsd: Number(betUsd) || 0.01,
        targetMultiplier: Number(targetMultiplier) || 2,
        rollOver,
        currency,
        spinsPerSec: Number(spinsPerSec) || 8,
        seedChangeEverySpins: Math.max(0, Math.floor(Number(seedChangeEverySpins) || 0)),
        seedChangeOnTargetHit,
        stopOnTargetHit,
        autoRerun,
        twoPhaseHunt,
        huntMultiplier: Number(huntMultiplier) || 30,
        endHuntMultiplier: Number(endHuntMultiplier) || 9900,
        repeatAfterMoonshot,
        vaultWins,
        vaultFullPayout,
        vaultMinProfitUsd: Math.max(0, Number(vaultMinProfitUsd) || 0),
        vaultPercent,
      })
    }, 400)
    return () => clearTimeout(t)
  }, [
    betUsd,
    targetMultiplier,
    rollOver,
    currency,
    spinsPerSec,
    seedChangeEverySpins,
    seedChangeOnTargetHit,
    stopOnTargetHit,
    autoRerun,
    twoPhaseHunt,
    huntMultiplier,
    endHuntMultiplier,
    repeatAfterMoonshot,
    vaultWins,
    vaultFullPayout,
    vaultMinProfitUsd,
    vaultPercent,
  ])

  const addLog = useCallback((msg: string) => {
    setLogLines((prev) => [`[${formatClock()}] ${msg}`, ...prev].slice(0, 100))
  }, [])

  const clearDiceRunSession = useCallback(() => {
    runIdRef.current += 1
    manualStopRef.current = true
    signalRef.current.cancelled = true
    setRunning(false)
    setBetList([])
    setChart(emptySeries())
    setStats(null)
    setLogLines([])
  }, [])

  useCasinoBetListReset(clearDiceRunSession)

  const buildConfig = useCallback((): DiceRunnerConfig | null => {
    const cfg: DiceRunnerConfig = {
      betUsd: Number(betUsd) || 0,
      targetMultiplier: Number(targetMultiplier) || 0,
      rollOver,
      currency,
      spinsPerSec: Number(spinsPerSec) || 0,
      seedChangeEverySpins: Math.max(0, Math.floor(Number(seedChangeEverySpins) || 0)),
      seedChangeOnTargetHit,
      stopOnTargetHit,
      autoRerun,
      twoPhaseHunt,
      huntMultiplier: Number(huntMultiplier) || 30,
      endHuntMultiplier: Number(endHuntMultiplier) || 9900,
      repeatAfterMoonshot,
      vaultWins,
      vaultFullPayout,
      vaultMinProfitUsd: Math.max(0, Number(vaultMinProfitUsd) || 0),
      vaultPercent,
    }
    if (!(cfg.betUsd > 0)) {
      setError(getT()('Der Einsatz muss größer als 0 sein.', 'The stake must be greater than 0.'))
      return null
    }
    if (cfg.twoPhaseHunt) {
      if (!(cfg.huntMultiplier >= 1.01)) {
        setError(getT()('Der Jagd-Multiplikator muss mindestens 1,01 sein.', 'Hunt multiplier must be at least 1.01.'))
        return null
      }
      if (!(cfg.endHuntMultiplier >= 1.01)) {
        setError(getT()('Der End-Multiplikator muss mindestens 1,01 sein.', 'The final multiplier must be at least 1.01.'))
        return null
      }
    } else if (!(cfg.targetMultiplier >= 1.01)) {
      setError(getT()('Der Ziel-Multiplikator muss mindestens 1,01 sein.', 'Target multiplier must be at least 1.01.'))
      return null
    }
    return cfg
  }, [
    betUsd,
    targetMultiplier,
    rollOver,
    currency,
    spinsPerSec,
    seedChangeEverySpins,
    seedChangeOnTargetHit,
    stopOnTargetHit,
    autoRerun,
    twoPhaseHunt,
    huntMultiplier,
    endHuntMultiplier,
    repeatAfterMoonshot,
    vaultWins,
    vaultFullPayout,
    vaultMinProfitUsd,
    vaultPercent,
  ])

  const handleStart = useCallback(async () => {
    const cfg = buildConfig()
    if (!cfg) return

    const runId = ++runIdRef.current
    setError('')
    setRunning(true)
    setWaitingForBalance(false)
    manualStopRef.current = false
    signalRef.current = { cancelled: false }
    setBetList([])
    setChart(emptySeries())
    setStats(null)
    sessionSpinRef.current = 0

    addLog(getT()('Wechselkurse werden geladen …', 'Loading exchange rates…'))
    let usdRates: Record<string, number> = {}
    try {
      usdRates = (await fetchCurrencyRates('')) ?? {}
    } catch {
      /* hasStakeRate entscheidet unten */
    }
    if (runIdRef.current !== runId) return
    if (!hasStakeRate(cfg.currency, usdRates)) {
      setError(missingRateMessage(cfg.currency))
      setRunning(false)
      return
    }

    try {
      await refreshWalletBalances()
    } catch {
      addLog(getT()('Guthaben nicht abrufbar, es gilt der letzte bekannte Stand.', 'Balance unavailable, using the last known one.'))
    }

    let sessionIndex = 0

    try {
      while (!manualStopRef.current && runIdRef.current === runId) {
      if (sessionIndex > 0) {
        addLog(getT()(`Lauf ${sessionIndex + 1} startet …`, `Starting run ${sessionIndex + 1} …`))
      }

      signalRef.current = { cancelled: false }
      const reason = await runDiceRunner(
        cfg,
        {
          onLog: addLog,
          onBetPlaced: (r) => {
            sessionSpinRef.current = r.spin
            const payoutUsdFixed = r.win ? r.betUsd * (r.payoutMultiplier || 1) : 0
            setBetList((prev) => [
              ...prev.slice(-49),
              {
                spin: r.spin,
                betUsd: r.betUsd,
                payoutUsd: payoutUsdFixed,
                multi: r.payoutMultiplier,
                win: r.win,
                profitUsd: r.profitUsd,
                phase: r.phase,
              },
            ])
            setChart((prev) => addToSeries(prev, r.profitUsd))
          },
          onStats: (s) => {
            setStats({
              spins: s.spins,
              profitUsd: s.profitUsd,
              wageredUsd: s.wageredUsd,
              betsPerSec: s.betsPerSec,
              lastMulti: s.lastMulti,
              vaultedUsd: s.vaultedUsd,
            })
          },
        },
        signalRef.current,
        usdRates
      )

      if (runIdRef.current !== runId) break
      if (manualStopRef.current) {
        addLog(getT()('Von Hand gestoppt.', 'Stopped by hand.'))
        break
      }

      if (reason === 'hit') {
        addLog(getT()('Fertig, Ziel-Multiplikator getroffen.', 'Done, target multiplier hit.'))
        if (cfg.autoRerun && cfg.stopOnTargetHit) {
          addLog(getT()('Kein weiterer Lauf, das Ziel ist getroffen.', 'No further run, the target was hit.'))
        }
        break
      }

      if (reason === 'moonshot_win') {
        addLog(getT()(`Fertig, End-Multiplikator ${cfg.endHuntMultiplier}× getroffen.`, `Done, final multiplier ${cfg.endHuntMultiplier}× hit.`))
        break
      }

      if (reason === 'balance') addLog(getT()('Gestoppt, das Guthaben reicht nicht.', 'Stopped, balance too low.'))
      else if (reason === 'error') addLog(getT()('Mit einem Fehler beendet.', 'Ended with an error.'))
      else if (reason === 'stopped') addLog(getT()('Gestoppt.', 'Stopped.'))

      if (reason === 'stopped' || !cfg.autoRerun || reason !== 'balance') break

      setWaitingForBalance(true)
      addLog(getT()('Wartet auf genug Guthaben …', 'Waiting for enough balance …'))

      let ready = false
      let pollCount = 0
      while (!manualStopRef.current && runIdRef.current === runId && !ready) {
        pollCount++
        try {
          await refreshWalletBalances()
        } catch (e) {
          addLog(getT()(`Guthaben nicht abrufbar: ${e instanceof Error ? e.message : String(e)}`, `Balance unavailable: ${e instanceof Error ? e.message : String(e)}`))
        }

        try {
          const freshRates = (await fetchCurrencyRates('')) ?? {}
          if (Object.keys(freshRates).length > 0) usdRates = freshRates
        } catch {
          /* keep previous rates */
        }

        const have = walletBalanceMajor(cfg.currency)
        const need = requiredBetMajor(cfg.currency, cfg.betUsd, usdRates)
        if (hasSufficientBalanceForBet(cfg.currency, cfg.betUsd, usdRates)) {
          ready = true
          addLog(getT()(`Guthaben reicht wieder (${have.toFixed(8)} ${cfg.currency.toUpperCase()}), neuer Lauf.`, `Balance is sufficient again (${have.toFixed(8)} ${cfg.currency.toUpperCase()}), new run.`))
        } else if (pollCount === 1 || pollCount % 5 === 0) {
          addLog(getT()(`Guthaben ${have.toFixed(8)}, nötig ${need.toFixed(8)} ${cfg.currency.toUpperCase()} (Prüfung ${pollCount})`, `Balance ${have.toFixed(8)}, needed ${need.toFixed(8)} ${cfg.currency.toUpperCase()} (check ${pollCount})`))
        }

        if (!ready && !manualStopRef.current) {
          await sleep(DICE_RUNNER_BALANCE_POLL_MS)
        }
      }

      if (runIdRef.current !== runId) break
      setWaitingForBalance(false)
      if (manualStopRef.current || !ready) break

      sessionIndex++
      }
    } finally {
      if (runIdRef.current === runId) {
        setRunning(false)
        setWaitingForBalance(false)
      }
    }
  }, [addLog, buildConfig])

  const handleStop = () => {
    manualStopRef.current = true
    signalRef.current.cancelled = true
  }
  useRunControl('originals-dice-runner', handleStop, stats?.profitUsd, undefined, stats?.wageredUsd ?? null)

  const num = (value: string, set: (next: string) => void) => [Number(value) || 0, (next: number) => set(next ? String(next) : '')] as const
  const locked = running

  return (
    <div className="kit kit-split">
      <div className="kit-main">
        {error && <p className="kit-alert" role="alert">{error}</p>}
        {waitingForBalance && <p className="kit-alert is-soft">{tr('Wartet auf Guthaben …', 'Waiting for balance …')}</p>}

        <section className="kit-panel">
          <div className="kit-head"><h2>{tr('Verlauf', 'History')}</h2></div>
          {!stats ? <p className="kit-note">{tr('Noch kein Lauf. Stell rechts alles ein und drück Starten.', 'No run yet. Set things up on the right, then press Start.')}</p> : (
            <dl className="kit-facts">
              <Fact label={tr('Ergebnis', 'Result')} tone={stats.profitUsd >= 0 ? 'up' : 'down'}>{formatFineUsd(stats.profitUsd, true)}</Fact>
              <Fact label="Spins">{stats.spins}</Fact>
              <Fact label={tr('Spins pro Sekunde', 'Spins per second')}>{formatFine(stats.betsPerSec)}</Fact>
              <Fact label={tr('Letzter Multiplikator', 'Last multiplier')}>{stats.lastMulti > 0 ? formatTimes(stats.lastMulti) : '—'}</Fact>
              {vaultWins && <Fact label={tr('Im Tresor', 'In the vault')}>{formatFineUsd(stats.vaultedUsd)}</Fact>}
            </dl>
          )}
          <Chart values={chart.values} label={tr('Ergebnis im Verlauf', 'Result over time')} />
        </section>

        {betList.length > 0 && (
          <section className="kit-panel">
            <div className="kit-head"><h2>{tr('Letzte Einsätze', 'Last bets')}</h2></div>
            <table className="kit-table">
              <thead>
                <tr>
                  <th>Spin</th>
                  <th className="is-left">{tr('Abschnitt', 'Phase')}</th>
                  <th>{tr('Einsatz ($)', 'Stake ($)')}</th>
                  <th>{tr('Multiplikator', 'Multiplier')}</th>
                  <th>{tr('Ergebnis ($)', 'Result ($)')}</th>
                </tr>
              </thead>
              <tbody>
                {[...betList].reverse().slice(0, 15).map((b) => (
                  <tr key={b.spin}>
                    <td>{b.spin}</td>
                    <td className="is-left">{b.phase === 'moonshot' ? 'Moonshot' : tr('Jagd', 'Hunt')}</td>
                    <td>{formatFine(b.betUsd)}</td>
                    <td>{b.multi > 0 ? formatTimes(b.multi) : '—'}</td>
                    <td className={`pult-net is-${b.profitUsd >= 0 ? 'up' : 'down'}`}>{b.profitUsd >= 0 ? '+' : ''}{formatFine(b.profitUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>

      <aside className="kit-panel kit-side pult-settings">
        <div className="kit-go">
          {running
            ? <button type="button" className="pult-btn is-hot" onClick={handleStop}>{tr('Stoppen', 'Stop')}</button>
            : <button type="button" className="pult-btn is-primary" onClick={handleStart}>{tr('Starten', 'Start')}</button>}
        </div>
        <section>
        <div className="kit-wide"><WorkbenchCurrencySelect value={currency} onChange={setCurrency} showBalances disabled={locked} /></div>
        <Row label={tr('Einsatz', 'Stake')} unit="$"><Num of={num(betUsd, setBetUsd)} decimals label={tr('Einsatz in Dollar', 'Stake in dollars')} disabled={locked} /></Row>
        {twoPhaseHunt ? (
          <>
            <Row label={tr('Jagd auf', 'Hunt for')} unit="×"><Num of={num(huntMultiplier, setHuntMultiplier)} decimals label={tr('Jagd-Multiplikator', 'Hunt multiplier')} disabled={locked} /></Row>
            <Row label={tr('Moonshot auf', 'Moonshot for')} unit="×" title={tr('Eine Wette mit dem ganzen Gewinn der Jagd', 'One bet with the whole hunt win')}><Num of={num(endHuntMultiplier, setEndHuntMultiplier)} decimals label={tr('End-Multiplikator', 'Final multiplier')} disabled={locked} /></Row>
          </>
        ) : (
          <Row label={tr('Ziel', 'Target')} unit="×"><Num of={num(targetMultiplier, setTargetMultiplier)} decimals label={tr('Ziel-Multiplikator', 'Target multiplier')} disabled={locked} /></Row>
        )}
        <Row label={tr('Tempo', 'Speed')} unit={tr('pro Sekunde', 'per second')}><Num of={num(spinsPerSec, setSpinsPerSec)} decimals max={30} label={tr('Spins pro Sekunde', 'Spins per second')} disabled={locked} /></Row>
        <Check of={[rollOver, setRollOver]} label={tr('Auf hohe Zahlen setzen (über)', 'Bet on high numbers (over)')} disabled={locked} />
        </section>
        <section>
        <h3>{tr('Jagd mit Moonshot', 'Hunt with moonshot')}</h3>
        <Check of={[twoPhaseHunt, setTwoPhaseHunt]} label={tr('Gewinn der Jagd auf ein hohes Ziel setzen', 'Put the hunt win on a high target')} disabled={locked} />
        {twoPhaseHunt && (
          <>
            <p className="kit-note">{tr('Nach einem Treffer folgt eine Wette mit dem ganzen Gewinn. Geht sie daneben, läuft die Jagd weiter.', 'After a hit, one bet with the whole win follows. If it misses, the hunt continues.')}</p>
            <Check of={[repeatAfterMoonshot, setRepeatAfterMoonshot]} label={tr('Nach Moonshot-Gewinn weiterjagen', 'Keep hunting after a moonshot win')} disabled={locked} />
          </>
        )}
        </section>
        <section>
        <h3>{tr('Danach', 'Afterwards')}</h3>
        <Check of={[stopOnTargetHit, setStopOnTargetHit]} label={tr('Bei Treffer stoppen', 'Stop on a hit')} disabled={locked} />
        <Check of={[autoRerun, setAutoRerun]} label={tr('Neu starten, sobald das Guthaben reicht', 'Restart once the balance is enough')} disabled={locked} />
        </section>
        <section>
        <h3>Seed</h3>
        <Row label={tr('Wechseln alle', 'Change every')} unit="Spins"><Num of={num(seedChangeEverySpins, setSeedChangeEverySpins)} label={tr('Seed wechseln nach so vielen Spins', 'Change seed after this many spins')} placeholder={tr('nie', 'never')} disabled={locked} /></Row>
        <Check of={[seedChangeOnTargetHit, setSeedChangeOnTargetHit]} label={tr('Bei Treffer wechseln', 'Change on a hit')} disabled={locked} />
        </section>
        <section>
        <h3>{tr('Tresor', 'Vault')}</h3>
        <Check of={[vaultWins, setVaultWins]} label={tr('Gewinne in den Tresor', 'Move wins to the vault')} disabled={locked}>
          {vaultWins && <><Num of={[vaultPercent, setVaultPercent]} min={1} max={100} label={tr('Anteil in Prozent', 'Share in percent')} disabled={locked} /><small>%</small></>}
        </Check>
        {vaultWins && (
          <>
            <Row label={tr('Erst ab Gewinn', 'Only from a win of')} unit="$"><Num of={num(vaultMinProfitUsd, setVaultMinProfitUsd)} decimals label={tr('Tresor ab Gewinn in Dollar', 'Vault from win in dollars')} placeholder={tr('jeder', 'any')} disabled={locked} /></Row>
            <Check of={[vaultFullPayout, setVaultFullPayout]} label={tr('Auch den Einsatz mitnehmen', 'Include the stake')} disabled={locked} />
          </>
        )}
        </section>

        {logLines.length > 0 && (
          <details>
            <summary>{tr('Protokoll', 'Log')}</summary>
            <pre className="kit-log kit-scroll">{logLines.join('\n')}</pre>
          </details>
        )}
      </aside>
    </div>
  )
}
