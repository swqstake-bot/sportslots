import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCurrencyRates } from '../../../api/stakeChallenges'
import { useCasinoBetListReset } from '../../../utils/casinoBetSession'
import { hasStakeRate, missingRateMessage } from '../../../../../utils/stakeRate'
import { addToSeries, emptySeries, type Series } from '../../../../../utils/series'
import { formatClock } from '../../../../Pult/pultFormat'
import { getT } from '../../../../../i18n/useT'
import { runOriginalsSession } from '../engine/runOriginalsSession'
import { createSignal, type SessionSignal } from '../engine/sessionSignal'
import type { OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import type { WorkbenchSettings } from '../workbench/workbenchStorage'
import {
  emptyScriptSessionStats,
  formatScriptSessionDuration,
  type ScriptSessionStats,
} from '../scriptEngine/scriptSessionStats'

export type OriginalsBetRow = {
  betIndex: number
  game: string
  betSizeUsd: number
  payoutUsd: number
  roundProfitUsd: number
  multi: number
  b2bMulti: number
  win: boolean
  betId?: string | null
  timestamp?: number
  nonce?: string
  kenoPicks?: number[]
  kenoDrawn?: number[]
  kenoHits?: number
  diceTarget?: number
  diceResult?: number
  limboTarget?: number
  limboResult?: number
  minesCount?: number
  diamondsCount?: number
  minesSelected?: number[]
  minesLocations?: number[]
  hiloCards?: string
  hiloRank?: string
  hiloSuit?: string
}

/** Cooldown in ms after stop before Start is re-enabled. */
const START_COOLDOWN_MS = 2000

function playBetSound(kind: 'win' | 'loss') {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.frequency.value = kind === 'win' ? 880 : 220
    gain.gain.value = 0.08
    osc.start()
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15)
    osc.stop(ctx.currentTime + 0.15)
  } catch {
    /* audio unavailable */
  }
}

export function useOriginalsSession(accessToken?: string, wbSettings?: WorkbenchSettings) {
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [startCooldownSecs, setStartCooldownSecs] = useState(0)
  const [logLines, setLogLines] = useState<string[]>([])
  const [betList, setBetList] = useState<OriginalsBetRow[]>([])
  const [stats, setStats] = useState<ScriptSessionStats | null>(null)
  const [chart, setChart] = useState<Series>(emptySeries)
  const signalRef = useRef<SessionSignal>(createSignal())
  const settingsRef = useRef(wbSettings)
  /** Stand des Laufs. Die Anzeige bekommt ihn höchstens fünfmal pro Sekunde, nicht nach jedem Einsatz. */
  const liveRef = useRef<{ bets: OriginalsBetRow[]; chart: Series; stats: ScriptSessionStats | null }>({ bets: [], chart: emptySeries(), stats: null })
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const betIndexOffsetRef = useRef(0)
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    settingsRef.current = wbSettings
  }, [wbSettings])

  const flush = useCallback(() => {
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current)
    flushTimerRef.current = null
    setBetList(liveRef.current.bets)
    setChart(liveRef.current.chart)
    setStats(liveRef.current.stats)
  }, [])
  const publish = useCallback((next: Partial<typeof liveRef.current>, now = false) => {
    liveRef.current = { ...liveRef.current, ...next }
    if (now) flush()
    else flushTimerRef.current ??= setTimeout(flush, 200)
  }, [flush])

  const addLog = useCallback((msg: string) => {
    // Newest first (packs hunt / general session log)
    setLogLines((prev) => [`[${formatClock()}] ${msg}`, ...prev].slice(0, 200))
  }, [])

  const startCooldown = useCallback(() => {
    setStartCooldownSecs(Math.ceil(START_COOLDOWN_MS / 1000))
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
    cooldownTimerRef.current = setInterval(() => {
      setStartCooldownSecs((s) => {
        if (s <= 1) {
          if (cooldownTimerRef.current) {
            clearInterval(cooldownTimerRef.current)
            cooldownTimerRef.current = null
          }
          return 0
        }
        return s - 1
      })
    }, 1000)
  }, [])

  useEffect(() => {
    return () => {
      // Spielansicht geschlossen: der Lauf endet mit, sonst spielt er unsichtbar weiter.
      signalRef.current.cancelled = true
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current)
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current)
    }
  }, [])

  const clearSession = useCallback(() => {
    signalRef.current.cancelled = true
    setRunning(false)
    setPaused(false)
    publish({ bets: [], chart: emptySeries(), stats: null }, true)
    setLogLines([])
  }, [publish])

  const resetStats = useCallback(() => {
    if (running) return
    publish({ bets: [], chart: emptySeries(), stats: null }, true)
  }, [running, publish])

  useCasinoBetListReset(clearSession)

  const stop = useCallback(() => {
    signalRef.current.cancelled = true
    signalRef.current.paused = false
    setRunning(false)
    setPaused(false)
    startCooldown()
    addLog(getT()('Gestoppt.', 'Stopped.'))
  }, [addLog, startCooldown])

  const pause = useCallback(() => {
    if (!running) return
    signalRef.current.paused = true
    setPaused(true)
    addLog(getT()('Pausiert.', 'Paused.'))
  }, [running, addLog])

  const resume = useCallback(() => {
    if (!running) return
    signalRef.current.paused = false
    setPaused(false)
    addLog(getT()('Geht weiter.', 'Resumed.'))
  }, [running, addLog])

  const armStopOnNextWin = useCallback(() => {
    if (!running) return
    signalRef.current.stopOnNextWin = true
    addLog(getT()('Stoppt beim nächsten Gewinn.', 'Stops on the next win.'))
  }, [running, addLog])

  const disarmStopOnNextWin = useCallback(() => {
    signalRef.current.stopOnNextWin = false
    addLog(getT()('Stoppt nicht mehr beim nächsten Gewinn.', 'No longer stops on the next win.'))
  }, [addLog])

  const start = useCallback(
    async (options: OriginalsWorkbenchOptions, currency: string) => {
      if (running || startCooldownSecs > 0) return
      const sig = createSignal()
      signalRef.current = sig
      betIndexOffsetRef.current = liveRef.current.bets.reduce(
        (max, row) => Math.max(max, row.betIndex),
        0
      )
      publish({ chart: emptySeries() }, true)
      setRunning(true)
      setPaused(false)

      let usdRates: Record<string, number> = {}
      try {
        usdRates = (await fetchCurrencyRates(accessToken ?? '')) ?? {}
      } catch {
        /* hasStakeRate entscheidet unten */
      }
      // Während des Ladens gestoppt oder neu gestartet: dieser Start gilt nicht mehr.
      if (sig.cancelled || signalRef.current !== sig) return
      if (!hasStakeRate(currency, usdRates)) {
        addLog(missingRateMessage(currency))
        setRunning(false)
        return
      }

      let token = accessToken
      if (!token?.trim()) {
        try {
          token = (await window.electronAPI?.getSessionToken?.()) ?? undefined
        } catch {
          token = undefined
        }
        if (sig.cancelled || signalRef.current !== sig) return
      }

      addLog(getT()(`Gestartet mit ${currency.toUpperCase()}.`, `Started with ${currency.toUpperCase()}.`))

      const runOnce = async () => {
        const wb = settingsRef.current
        await runOriginalsSession(
          {
            ...options,
            _betIndexOffset: betIndexOffsetRef.current,
            asyncMode: wb?.asyncMode,
            requestInterval: wb?.requestInterval ?? options.requestInterval,
            _workbenchSettings: wb
              ? {
                  clientSeed: wb.clientSeed,
                  maxFiatBetSize: wb.maxFiatBetSize,
                  turboMode: wb.turboMode,
                  turboFireIntervalMs: wb.turboFireIntervalMs,
                  turboMaxInFlight: wb.turboMaxInFlight,
                  requestInterval: wb.requestInterval,
                  forceRestartDelaySeconds: wb.forceRestartDelaySeconds,
                  requestIntervalRateLimitIncrement: wb.requestIntervalRateLimitIncrement,
                }
              : undefined,
          },
          currency,
          {
            onLog: addLog,
            onBetPlaced: (r) => {
              if (r.error) {
                addLog(r.error)
                return
              }
              const betSizeUsd = Number(r.betSizeUsd ?? 0)
              const payoutUsd = Number(r.payoutUsd ?? 0)
              const win =
                r.win != null
                  ? Boolean(r.win)
                  : payoutUsd > betSizeUsd + 1e-12
              const roundProfitUsd =
                r.roundProfitUsd != null ? Number(r.roundProfitUsd) : payoutUsd - betSizeUsd
              const multi =
                r.multi != null && Number(r.multi) > 0
                  ? Number(r.multi)
                  : win && betSizeUsd > 0
                    ? payoutUsd / betSizeUsd
                    : 0
              if (settingsRef.current?.soundOnWin && win) playBetSound('win')
              if (settingsRef.current?.soundOnLoss && !win) playBetSound('loss')
              const row: OriginalsBetRow = {
                betIndex: Number(r.betIndex ?? 0),
                game: (r.game || options.game || 'dice').toUpperCase(),
                betSizeUsd,
                payoutUsd,
                roundProfitUsd,
                multi,
                b2bMulti: win ? Number(r.b2bMulti ?? 0) : 0,
                win,
                betId: r.betId ?? null,
                timestamp: r.timestamp ?? Date.now(),
                nonce: r.nonce,
                kenoPicks: r.kenoPicks,
                kenoDrawn: r.kenoDrawn,
                kenoHits: r.kenoHits,
                diceTarget: r.diceTarget,
                diceResult: r.diceResult,
                limboTarget: r.limboTarget,
                limboResult: r.limboResult,
                minesCount: r.minesCount,
                diamondsCount: r.diamondsCount,
                minesSelected: r.minesSelected,
                minesLocations: r.minesLocations,
                hiloCards: r.hiloCards,
                hiloRank: r.hiloRank,
                hiloSuit: r.hiloSuit,
              }
              const prev = liveRef.current.bets
              const idx = prev.findIndex((b) => b.betIndex === row.betIndex)
              publish({
                bets: idx < 0
                  ? [row, ...prev].slice(0, 500)
                  : prev.map((old, i) => (i === idx ? { ...old, ...row, betId: row.betId ?? old.betId } : old)),
              })
            },
            onStats: (next) => publish({
              stats: next,
              chart: addToSeries(liveRef.current.chart, next.profit),
            }),
            onBetShareId: (betIndex, betId) => {
              if (!liveRef.current.bets.some((row) => row.betIndex === betIndex)) return
              publish({ bets: liveRef.current.bets.map((row) => (row.betIndex === betIndex ? { ...row, betId } : row)) })
            },
            onConditionStop: stop,
            onResetStats: () => {
              publish({ bets: [], chart: emptySeries(), stats: null })
              addLog(getT()('Statistik durch eine Regel geleert.', 'Statistics cleared by a rule.'))
            },
            onVaultDeposit: (usd) => addLog(getT()(`In den Tresor gelegt: ${usd.toFixed(4)} $`, `Moved to the vault: $${usd.toFixed(4)}`)),
          },
          sig,
          usdRates,
          token
        )
      }

      try {
        for (;;) {
          await runOnce()
          const wb = settingsRef.current
          if (sig.cancelled || !wb?.forceRestartBetting) break
          // Bleibt „läuft“, damit Stoppen auch in der Pause greift und kein zweiter Lauf daneben startet.
          const delayMs = Math.max(500, (wb.forceRestartDelaySeconds ?? 15) * 1000)
          addLog(getT()(`Neustart in ${Math.round(delayMs / 1000)} s.`, `Restart in ${Math.round(delayMs / 1000)} s.`))
          const resumeAt = Date.now() + delayMs
          while (!sig.cancelled && Date.now() < resumeAt) {
            await new Promise((resolve) => setTimeout(resolve, 250))
          }
          if (sig.cancelled) break
          betIndexOffsetRef.current = liveRef.current.bets.reduce((max, row) => Math.max(max, row.betIndex), 0)
          publish({ chart: emptySeries() }, true)
        }
      } catch (error) {
        addLog(`${getT()('Fehler', 'Error')}: ${error instanceof Error ? error.message : String(error)}`)
      }

      // Nach Stopp und Neustart gehört die Anzeige dem neuen Lauf.
      if (signalRef.current !== sig) return
      setRunning(false)
      setPaused(false)
      if (sig.cancelled) return
      startCooldown()
      addLog(getT()('Fertig.', 'Finished.'))
    },
    [accessToken, addLog, running, startCooldownSecs, stop, startCooldown, publish]
  )

  return {
    running,
    paused,
    startCooldownSecs,
    start,
    stop,
    pause,
    resume,
    armStopOnNextWin,
    disarmStopOnNextWin,
    clearSession,
    resetStats,
    logLines,
    betList,
    stats,
    chart: chart.values,
    formatDuration: formatScriptSessionDuration,
    emptyStats: emptyScriptSessionStats,
  }
}
