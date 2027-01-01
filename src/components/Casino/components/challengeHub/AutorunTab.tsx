import { memo, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useUserStore } from '../../../../store/userStore'
import { useStakeSiteStore } from '../../../../store/stakeSiteStore'
import { hasStakeRate, missingRateMessage } from '../../../../utils/stakeRate'
import { useRunControl } from '../../../../engine/runControls'
import { fetchCurrencyRates } from '../../api/stakeChallenges'
import { getProvider } from '../../api/providers'
import { parseBetResponse } from '../../utils/parseBetResponse'
import { toMinor } from '../../utils/formatAmount'
import { convertMinorToUsdMajor } from '../../utils/monetaryContract'
import { notify } from '../../utils/notifications'
import { publishChallengeHubBet } from '../../utils/challengeHubLiveFeed'
import type { HubStatsPayload } from './hubTypes'
import { computeBetFromMinBetAndSession } from './autorunBetSizing'
import {
  createDefaultAutorunConfig,
  createEmptyRule,
  normalizeAutorunConfig,
  type AutorunConfig,
  type AutorunRule,
} from './autorunTypes'
import { loadAutorunConfigFromStorage, saveAutorunConfigToStorage } from './autorunPersistence'
import { ALL_CURRENCIES, buildSelectableCurrencyOptions, groupSelectableCurrencyOptions, isEuGoldCoinCode } from '../../constants/currencies'
import { Check, CurrencyPick, Fact, Num, Row } from '../../../Pult/kit'
import { formatCount, formatMulti, formatNet, formatUsd, netTone } from '../../../Pult/pultFormat'
import { getT, useT } from '../../../../i18n/useT'
import { RuleSlotField } from './RuleSlotField'

const MAX_LOG_LINES = 40
const SPIN_GAP_MS = 180
const MAX_SPIN_ERRORS = 20

type ParsedBet = {
  success: boolean
  error?: string
  winAmount?: number
  netResult: number
  multiplier?: number
  roundId?: string | number | null
}

type SpinContext = {
  rule: AutorunRule
  session: unknown
  betAmount: number
  usdAt: number
  slot: { slug: string; name?: string; providerId: string }
  slotName: string
}

function getRateForCurrency(rates: Record<string, number>, code: string) {
  const c = (code || '').toLowerCase()
  if (c === 'usd' || c === 'usdc' || c === 'usdt') return 1
  if (c === 'sweeps' || c === 'gold' || c === 'xsc' || c === 'xgc' || c === 'xswp' || c === 'sc' || c === 'gc') return rates[c] || 1
  return rates[c] || 0
}

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms))
}

export interface AutorunTabProps {
  accessToken: string
  webSlots: { slug: string; name?: string; providerId: string }[]
  onHubStatsChange?: (payload: HubStatsPayload) => void
}

export const AutorunTab = memo(function AutorunTab({ accessToken, webSlots, onHubStatsChange }: AutorunTabProps) {
  const t = useT()
  const availableCurrencies = useUserStore((s) => s.availableCurrencies)
  const preferredSite = useStakeSiteStore((s) => s.preferredSite)
  const isEuGoldCoins = preferredSite === 'eu'

  const [config, setConfig] = useState<AutorunConfig>(() => loadAutorunConfigFromStorage() ?? createDefaultAutorunConfig())
  const [isRunning, setIsRunning] = useState(false)
  const [logs, setLogs] = useState<string[]>([])
  const [liveBalanceUsd, setLiveBalanceUsd] = useState<number | null>(null)
  const [activeRule, setActiveRule] = useState<{ id: string; betUsd: number } | null>(null)
  const [sessionSpinCount, setSessionSpinCount] = useState(0)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [sessionWageredUsd, setSessionWageredUsd] = useState(0)
  const [sessionPayoutUsd, setSessionPayoutUsd] = useState(0)
  const [sessionProfitUsd, setSessionProfitUsd] = useState(0)
  const [sessionBestMulti, setSessionBestMulti] = useState(0)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const configRef = useRef(config)
  const accessTokenRef = useRef(accessToken)
  const webSlotsRef = useRef(webSlots)
  const runningRef = useRef(false)
  const sessionRef = useRef<unknown>(null)
  const activeSlugRef = useRef<string | null>(null)
  const activeRuleIdRef = useRef<string | null>(null)
  const totalSpinsRef = useRef(0)
  const ruleSpinCountsRef = useRef<Record<string, number>>({})
  const losingStreakRef = useRef(0)
  const startTimeRef = useRef<number | null>(null)
  const ratesRef = useRef<Record<string, number> | null>(null)
  const spinContextRef = useRef<SpinContext | null>(null)
  const lastRuleScanAtRef = useRef(0)
  const sessionKpiRef = useRef({ wagered: 0, payout: 0, profit: 0, bestMulti: 0 })

  useEffect(() => {
    accessTokenRef.current = accessToken
    webSlotsRef.current = webSlots
  }, [accessToken, webSlots])

  const euWalletCurrency = useMemo(() => {
    if (!isEuGoldCoins) return null
    if (isEuGoldCoinCode(config.sourceCurrency)) return config.sourceCurrency
    if (isEuGoldCoinCode(config.targetCurrency)) return config.targetCurrency
    return 'sweeps'
  }, [isEuGoldCoins, config.sourceCurrency, config.targetCurrency])

  /** Site-aware currencies (no setState-in-effect): .com strips leftover GC/SC after .eu. */
  const effectiveConfig = useMemo(() => {
    if (isEuGoldCoins) {
      const coin = euWalletCurrency || 'sweeps'
      if (config.sourceCurrency === coin && config.targetCurrency === coin) return config
      return { ...config, sourceCurrency: coin, targetCurrency: coin }
    }
    const src = isEuGoldCoinCode(config.sourceCurrency) ? 'usdc' : config.sourceCurrency
    const tgt = isEuGoldCoinCode(config.targetCurrency) ? 'usd' : config.targetCurrency
    if (src === config.sourceCurrency && tgt === config.targetCurrency) return config
    return { ...config, sourceCurrency: src, targetCurrency: tgt }
  }, [config, isEuGoldCoins, euWalletCurrency])

  useEffect(() => {
    configRef.current = effectiveConfig
  }, [effectiveConfig])

  const applySessionTotals = useCallback((totals: { wagered: number; payout: number; profit: number; bestMulti: number }) => {
    sessionKpiRef.current = {
      wagered: Number(totals?.wagered) || 0,
      payout: Number(totals?.payout) || 0,
      profit: Number(totals?.profit) || 0,
      bestMulti: Number(totals?.bestMulti) || 0,
    }
    setSessionWageredUsd(sessionKpiRef.current.wagered)
    setSessionPayoutUsd(sessionKpiRef.current.payout)
    setSessionProfitUsd(sessionKpiRef.current.profit)
    setSessionBestMulti(sessionKpiRef.current.bestMulti)
  }, [])

  const pushLog = useCallback((msg: string) => {
    const line = `${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}  ${msg}`
    setLogs((prev) => [...prev.slice(-(MAX_LOG_LINES - 1)), line])
  }, [])

  const stopAll = useCallback(
    (reason: string) => {
      runningRef.current = false
      setIsRunning(false)
      sessionRef.current = null
      activeSlugRef.current = null
      activeRuleIdRef.current = null
      spinContextRef.current = null
      ratesRef.current = null
      setRunStartedAt(null)
      pushLog(`${getT()('Gestoppt', 'Stopped')}: ${reason}`)
      notify(getT()('Guthaben-Regeln', 'Balance rules'), reason)
      onHubStatsChange?.({
        source: 'autorun',
        queued: 0,
        running: 0,
        completed: totalSpinsRef.current,
        bestMulti: sessionKpiRef.current.bestMulti,
        ts: Date.now(),
      })
    },
    [onHubStatsChange, pushLog]
  )

  /** Guthaben der Währung, aus der gesetzt wird. Die oben in der App gewählte Währung kann eine andere sein. */
  const walletUsd = useCallback((rates: Record<string, number>) => {
    const st = useUserStore.getState()
    const balCur = (configRef.current.sourceCurrency || 'usdc').toLowerCase()
    const raw = Number(st.balances[balCur] ?? 0)
    const minor = toMinor(raw, balCur)
    const conv = convertMinorToUsdMajor(minor, balCur, rates)
    return conv.usd != null && Number.isFinite(conv.usd) ? conv.usd : 0
  }, [])

  const checkGlobalStops = useCallback(
    (cfg: AutorunConfig, balanceUsd: number): boolean => {
      const started = startTimeRef.current
      if (started != null && cfg.stops.maxRuntimeMinutes != null) {
        const mins = (Date.now() - started) / 60000
        if (mins >= cfg.stops.maxRuntimeMinutes) {
          stopAll(getT()('Laufzeit erreicht', 'Run time reached'))
          return true
        }
      }
      if (cfg.stops.stopLossUsd != null && balanceUsd < cfg.stops.stopLossUsd) {
        stopAll(getT()(`Guthaben unter ${formatUsd(cfg.stops.stopLossUsd)}`, `Balance below ${formatUsd(cfg.stops.stopLossUsd)}`))
        return true
      }
      if (cfg.stops.takeProfitUsd != null && balanceUsd >= cfg.stops.takeProfitUsd) {
        stopAll(getT()(`Guthaben hat ${formatUsd(cfg.stops.takeProfitUsd)} erreicht`, `Balance reached ${formatUsd(cfg.stops.takeProfitUsd)}`))
        return true
      }
      if (cfg.stops.maxTotalSpins != null && totalSpinsRef.current >= cfg.stops.maxTotalSpins) {
        stopAll(getT()('Spin-Grenze erreicht', 'Spin limit reached'))
        return true
      }
      if (cfg.stops.maxLosingStreak != null && losingStreakRef.current >= cfg.stops.maxLosingStreak) {
        stopAll(getT()(`${cfg.stops.maxLosingStreak} Verluste in Folge`, `${cfg.stops.maxLosingStreak} losses in a row`))
        return true
      }
      return false
    },
    [stopAll]
  )

  /** Regeln + Session neu wählen. `true` = Autorun komplett beendet (Stop-Bedingung). */
  const runRuleScan = useCallback(async (): Promise<boolean> => {
    const cfg = configRef.current
    const token = accessTokenRef.current
    if (!token) {
      pushLog(getT()('Nicht bei Stake angemeldet.', 'Not signed in to Stake.'))
      spinContextRef.current = null
      return false
    }

    let rates: Record<string, number> | null = null
    try {
      rates = await fetchCurrencyRates(token)
    } catch {
      pushLog(getT()('Wechselkurse nicht erreichbar, nächster Versuch folgt.', 'Exchange rates unavailable, trying again.'))
      spinContextRef.current = null
      return false
    }
    if (!rates || typeof rates !== 'object') {
      pushLog(getT()('Wechselkurse nicht lesbar.', 'Exchange rates unreadable.'))
      spinContextRef.current = null
      return false
    }
    ratesRef.current = rates
    if (!hasStakeRate(cfg.sourceCurrency, rates)) {
      pushLog(missingRateMessage(cfg.sourceCurrency))
      spinContextRef.current = null
      return false
    }

    const balanceUsd = walletUsd(rates)
    setLiveBalanceUsd(balanceUsd)

    if (checkGlobalStops(cfg, balanceUsd)) return true

    const rawTarget = String(cfg.targetCurrency || '').toLowerCase()
    const rawSource = String(cfg.sourceCurrency || '').toLowerCase()
    let tCurr: string
    let sCurr: string
    if (isEuGoldCoins) {
      const coin = isEuGoldCoinCode(rawSource)
        ? rawSource
        : isEuGoldCoinCode(rawTarget)
          ? rawTarget
          : 'sweeps'
      tCurr = coin
      sCurr = coin
    } else {
      // .com: ignore leftover GC/SC from a previous .eu config
      sCurr = isEuGoldCoinCode(rawSource) ? 'usdc' : rawSource
      tCurr = isEuGoldCoinCode(rawTarget) ? 'usd' : rawTarget
    }
    const rate = getRateForCurrency(rates, tCurr)
    if (!rate || rate <= 0) {
      pushLog(missingRateMessage(tCurr))
      spinContextRef.current = null
      return false
    }

    const sortedRules = [...cfg.rules].sort((a, b) => b.thresholdUsd - a.thresholdUsd)
    let chosen: SpinContext | null = null

    for (const rule of sortedRules) {
      if (balanceUsd + 1e-9 < rule.thresholdUsd) continue
      const max = rule.maxSpins
      const done = ruleSpinCountsRef.current[rule.id] || 0
      if (max != null && done >= max) continue

      const slug = String(rule.slotSlug || '').toLowerCase()
      const slot = webSlotsRef.current.find((s) => String(s.slug).toLowerCase() === slug)
      if (!slot) {
        pushLog(getT()(`Slot „${rule.slotSlug}“ nicht gefunden`, `Slot “${rule.slotSlug}” not found`))
        continue
      }

      const provider = getProvider(slot.providerId) as {
        startSession?: (t: string, sl: string, src: string, tgt: string) => Promise<unknown>
        placeBet?: (...args: unknown[]) => Promise<unknown>
      }
      if (!provider?.startSession || !provider?.placeBet) continue

      let sess = sessionRef.current
      const sameSlot = activeSlugRef.current === slug && sess != null
      if (!sameSlot) {
        try {
          sess = await provider.startSession(token, slot.slug, sCurr, tCurr)
          sessionRef.current = sess
          activeSlugRef.current = slug
          pushLog(getT()(`Verbunden mit ${slot.name || slot.slug}`, `Connected to ${slot.name || slot.slug}`))
        } catch (e) {
          pushLog(`${slot.name || slot.slug}: ${e instanceof Error ? e.message : String(e)}`)
          continue
        }
      }

      const { betAmount, usdAt } = computeBetFromMinBetAndSession(
        sess as { betLevels?: number[] },
        tCurr,
        rate,
        rule.betUsd
      )
      if (balanceUsd + 1e-6 < usdAt) {
        pushLog(getT()(`Guthaben reicht nicht für ${formatUsd(usdAt)} auf ${slot.name || slug}, nächste Regel`, `Balance too low for ${formatUsd(usdAt)} on ${slot.name || slug}, trying the next rule`))
        continue
      }
      chosen = {
        rule,
        session: sess,
        betAmount,
        usdAt,
        slot,
        slotName: slot.name || slot.slug,
      }
      break
    }

    if (!chosen) {
      spinContextRef.current = null
      setActiveRule(null)
      return false
    }

    spinContextRef.current = chosen
    if (activeRuleIdRef.current !== chosen.rule.id) {
      activeRuleIdRef.current = chosen.rule.id
      setActiveRule({ id: chosen.rule.id, betUsd: chosen.usdAt })
    }
    return false
  }, [pushLog, walletUsd, checkGlobalStops, isEuGoldCoins])

  useEffect(() => {
    if (!isRunning) return
    const id = window.setInterval(() => setNowTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [isRunning])

  useEffect(() => {
    if (!isRunning) return
    runningRef.current = true
    let cancelled = false
    let errorsInRow = 0
    const runStart = startTimeRef.current
    /** Nach einem Fehler neue Verbindung holen: eine abgelaufene würde sonst endlos weiter benutzt. */
    const afterSpinError = async () => {
      spinContextRef.current = null
      sessionRef.current = null
      activeSlugRef.current = null
      errorsInRow += 1
      if (!cancelled && errorsInRow >= MAX_SPIN_ERRORS) {
        stopAll(getT()(`${errorsInRow} Fehler in Folge`, `${errorsInRow} errors in a row`))
        return
      }
      await sleep(2000)
    }

    const engine = async () => {
      while (!cancelled && runningRef.current) {
        const cfg = configRef.current
        const scanMs = Math.max(2000, Math.min(120_000, cfg.scanIntervalSec * 1000))
        const needRuleScan =
          spinContextRef.current == null || Date.now() - lastRuleScanAtRef.current >= scanMs

        if (needRuleScan) {
          const stopped = await runRuleScan()
          lastRuleScanAtRef.current = Date.now()
          if (stopped || !runningRef.current) return
          if (!spinContextRef.current) {
            await sleep(400)
            continue
          }
        }

        const rates = ratesRef.current
        if (!rates) {
          await sleep(500)
          continue
        }

        const ctx = spinContextRef.current!
        const balanceUsd = walletUsd(rates)
        setLiveBalanceUsd(balanceUsd)

        if (checkGlobalStops(configRef.current, balanceUsd)) return

        if (balanceUsd + 1e-9 < ctx.rule.thresholdUsd) {
          spinContextRef.current = null
          continue
        }

        const maxSp = ctx.rule.maxSpins
        const doneRule = ruleSpinCountsRef.current[ctx.rule.id] || 0
        if (maxSp != null && doneRule >= maxSp) {
          spinContextRef.current = null
          continue
        }

        const tCurr = cfg.targetCurrency
        const tgtRate = getRateForCurrency(rates, tCurr)
        if (!tgtRate || tgtRate <= 0) {
          spinContextRef.current = null
          await sleep(500)
          continue
        }

        const sized = computeBetFromMinBetAndSession(
          ctx.session as { betLevels?: number[] },
          tCurr,
          tgtRate,
          ctx.rule.betUsd
        )
        ctx.betAmount = sized.betAmount
        ctx.usdAt = sized.usdAt

        if (balanceUsd + 1e-6 < ctx.usdAt) {
          spinContextRef.current = null
          continue
        }

        const provider = getProvider(ctx.slot.providerId) as {
          placeBet?: (s: unknown, a: number, ...rest: unknown[]) => Promise<unknown>
        }

        try {
          const raw = await provider.placeBet!(ctx.session, ctx.betAmount, false, false, { slotSlug: ctx.slot.slug })
          // Inzwischen gestoppt und neu gestartet: dieser Spin gehört zum alten Lauf.
          if (startTimeRef.current !== runStart) return
          // Die Anbieter liefern { data, session, nextSeq }; die nächste Runde braucht die fortgeschriebene Session.
          const result = raw as { data: object; session?: object; nextSeq?: number }
          ctx.session = result.session ?? { ...(ctx.session as object), seq: result.nextSeq }
          sessionRef.current = ctx.session
          const parsed = parseBetResponse(result.data, ctx.betAmount) as unknown as ParsedBet
          totalSpinsRef.current += 1
          setSessionSpinCount(totalSpinsRef.current)
          ruleSpinCountsRef.current[ctx.rule.id] = (ruleSpinCountsRef.current[ctx.rule.id] || 0) + 1

          if (!parsed.success) {
            pushLog(`${getT()('Spin fehlgeschlagen', 'Spin failed')}: ${parsed.error || getT()('unbekannt', 'unknown')}`)
            await afterSpinError()
            continue
          }
          errorsInRow = 0
          const betUsd = Number(convertMinorToUsdMajor(ctx.betAmount, cfg.targetCurrency, rates)?.usd) || 0
          const winUsd = Number(convertMinorToUsdMajor(parsed.winAmount ?? 0, cfg.targetCurrency, rates)?.usd) || 0
          const spinBestMulti = Number(parsed.multiplier)
          applySessionTotals({
            wagered: sessionKpiRef.current.wagered + betUsd,
            payout: sessionKpiRef.current.payout + winUsd,
            profit: sessionKpiRef.current.profit + (winUsd - betUsd),
            bestMulti: Number.isFinite(spinBestMulti) && spinBestMulti > sessionKpiRef.current.bestMulti
              ? spinBestMulti
              : sessionKpiRef.current.bestMulti,
          })
          const autorunFeedId = parsed.roundId != null && String(parsed.roundId).trim() !== ''
            ? `autorun:${String(parsed.roundId)}`
            : `autorun:${ctx.slot.slug}:${totalSpinsRef.current}:${Date.now()}`
          publishChallengeHubBet({
            id: autorunFeedId,
            slotSlug: ctx.slot.slug,
            slotName: ctx.slotName,
            betAmount: ctx.betAmount,
            winAmount: parsed.winAmount ?? 0,
            currencyCode: cfg.targetCurrency.toUpperCase(),
            roundId: parsed.roundId != null ? String(parsed.roundId) : null,
            sourceTag: `autorun:${ctx.slot.slug}`,
            hubSettlement: 'settled',
            settlementSource: 'autorun',
          })
          onHubStatsChange?.({
            source: 'autorun',
            queued: 0,
            running: 1,
            completed: totalSpinsRef.current,
            bestMulti: sessionKpiRef.current.bestMulti,
            ts: Date.now(),
          })
          if (parsed.netResult < 0) losingStreakRef.current += 1
          else losingStreakRef.current = 0

          pushLog(`${ctx.slotName}: ${formatNet(winUsd - betUsd)}${spinBestMulti > 0 ? `, ${formatMulti(spinBestMulti)}` : ''}`)
          if (cancelled) return

          if (
            cfg.stops.stopOnMultiplier != null &&
            parsed.multiplier != null &&
            Number.isFinite(parsed.multiplier) &&
            parsed.multiplier >= cfg.stops.stopOnMultiplier
          ) {
            stopAll(getT()(`Treffer mit ${formatMulti(parsed.multiplier)}`, `Hit of ${formatMulti(parsed.multiplier)}`))
            return
          }

          if (cfg.stops.maxTotalSpins != null && totalSpinsRef.current >= cfg.stops.maxTotalSpins) {
            stopAll(getT()('Spin-Grenze erreicht', 'Spin limit reached'))
            return
          }
          if (cfg.stops.maxLosingStreak != null && losingStreakRef.current >= cfg.stops.maxLosingStreak) {
            stopAll(getT()(`${cfg.stops.maxLosingStreak} Verluste in Folge`, `${cfg.stops.maxLosingStreak} losses in a row`))
            return
          }
        } catch (e) {
          if (cancelled) return
          pushLog(`${getT()('Spin fehlgeschlagen', 'Spin failed')}: ${e instanceof Error ? e.message : String(e)}`)
          await afterSpinError()
          continue
        }

        await sleep(SPIN_GAP_MS)
      }
    }

    void engine()
    return () => {
      cancelled = true
    }
  }, [isRunning, runRuleScan, pushLog, stopAll, walletUsd, checkGlobalStops, applySessionTotals, onHubStatsChange])

  useEffect(() => {
    const t = window.setTimeout(() => saveAutorunConfigToStorage(effectiveConfig), 400)
    return () => clearTimeout(t)
  }, [effectiveConfig])

  const runtimeLabel = useMemo(() => {
    if (!isRunning || runStartedAt == null) return '—'
    const s = Math.floor((nowTick - runStartedAt) / 1000)
    const m = Math.floor(s / 60)
    const r = s % 60
    return `${m}m ${r}s`
  }, [isRunning, nowTick, runStartedAt])

  const handleStart = () => {
    if (!accessToken) {
      pushLog(getT()('Nicht bei Stake angemeldet.', 'Not signed in to Stake.'))
      return
    }
    totalSpinsRef.current = 0
    ruleSpinCountsRef.current = {}
    losingStreakRef.current = 0
    applySessionTotals({ wagered: 0, payout: 0, profit: 0, bestMulti: 0 })
    sessionRef.current = null
    activeSlugRef.current = null
    activeRuleIdRef.current = null
    spinContextRef.current = null
    ratesRef.current = null
    lastRuleScanAtRef.current = 0
    const t0 = Date.now()
    startTimeRef.current = t0
    setRunStartedAt(t0)
    runningRef.current = true
    setIsRunning(true)
    setSessionSpinCount(0)
    pushLog(getT()('Gestartet', 'Started'))
    onHubStatsChange?.({
      source: 'autorun',
      queued: 0,
      running: 1,
      completed: 0,
      bestMulti: sessionKpiRef.current.bestMulti,
      ts: Date.now(),
    })
  }

  const handleStop = () => {
    runningRef.current = false
    spinContextRef.current = null
    setIsRunning(false)
    setRunStartedAt(null)
    pushLog(getT()('Von Hand gestoppt', 'Stopped by hand'))
    onHubStatsChange?.({
      source: 'autorun',
      queued: 0,
      running: 0,
      completed: totalSpinsRef.current,
      bestMulti: sessionKpiRef.current.bestMulti,
      ts: Date.now(),
    })
  }

  useRunControl('casino-balance', handleStop, sessionProfitUsd, () => {
    runningRef.current = false
  }, sessionWageredUsd)

  const updateRule = (id: string, patch: Partial<AutorunRule>) => {
    setConfig((c) => ({
      ...c,
      rules: c.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }))
  }

  const addRule = () => {
    setConfig((c) => ({ ...c, rules: [...c.rules, createEmptyRule()] }))
  }

  const deleteRule = (id: string) => {
    setConfig((c) => ({ ...c, rules: c.rules.filter((r) => r.id !== id) }))
  }

  const saveJsonFile = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'autorun-config.json'
    a.click()
    URL.revokeObjectURL(url)
    pushLog(getT()('Regeln als Datei gespeichert.', 'Rules saved as a file.'))
  }

  const onPickJsonFile = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'))
        setConfig(normalizeAutorunConfig(parsed))
        pushLog(getT()(`Regeln geladen: ${file.name}`, `Rules loaded: ${file.name}`))
      } catch {
        pushLog(getT()('Die Datei enthält keine lesbaren Regeln.', 'The file contains no readable rules.'))
      }
    }
    reader.readAsText(file)
  }

  const currencyGroups = useMemo(() => {
    const site = isEuGoldCoins ? 'eu' : 'com'
    const group = (owned: string[] | null) => {
      const { crypto, fiat, goldCoins } = groupSelectableCurrencyOptions(buildSelectableCurrencyOptions({ site, ownedCodes: owned, baseList: ALL_CURRENCIES }))
      return [{ label: t('Krypto', 'Crypto'), options: crypto }, { label: 'Fiat', options: fiat }, { label: 'Stake.eu', options: goldCoins }]
    }
    return { source: group(availableCurrencies?.length ? availableCurrencies : null), target: group(null) }
  }, [isEuGoldCoins, availableCurrencies, t])

  const rules = config.rules
  /** Nach Schwelle ordnen, aber erst beim Verlassen der Zeile, damit sie beim Tippen nicht springt. */
  const sortRules = () => setConfig((c) => ({ ...c, rules: [...c.rules].sort((a, b) => a.thresholdUsd - b.thresholdUsd) }))
  const ready = rules.length > 0 && rules.every((rule) => rule.slotSlug)
  const setStop = (key: keyof AutorunConfig['stops']) => (value: number | null) => setConfig((c) => ({ ...c, stops: { ...c.stops, [key]: value } }))
  /** Häkchen mit Zahl dahinter: null bedeutet aus. */
  const stopRow = (key: keyof AutorunConfig['stops'], label: string, unit: string, start: number, options: { decimals?: boolean; min?: number } = {}) => {
    const value = config.stops[key]
    return (
      <Check of={[value != null, (on) => setStop(key)(on ? start : null)]} label={label} disabled={isRunning}>
        <Num of={[value ?? start, setStop(key)]} min={options.min ?? 0} decimals={options.decimals} label={label} disabled={isRunning || value == null} />
        <small>{unit}</small>
      </Check>
    )
  }

  return (
    <div className="kit kit-split is-wide">
      <div className="kit-main">
        {(isRunning || sessionSpinCount > 0) && (
          <section className="kit-panel" aria-label={t('Verlauf', 'Progress')}>
            <div className="kit-head"><h2>{isRunning ? t('Läuft', 'Running') : t('Gestoppt', 'Stopped')}{isRunning && <small>{runtimeLabel}</small>}</h2></div>
            {isRunning && !activeRule && <p className="kit-alert is-soft">{t('Gerade passt keine Regel. Sobald das Guthaben eine Schwelle erreicht, geht es weiter.', 'No rule matches right now. Play resumes once the balance reaches a threshold.')}</p>}
            <dl className="kit-facts">
              <Fact label={t('Ergebnis', 'Result')} tone={netTone(sessionProfitUsd)}>{formatNet(sessionProfitUsd)}</Fact>
              <Fact label={t('Guthaben', 'Balance')}>{liveBalanceUsd == null ? '–' : formatUsd(liveBalanceUsd)}</Fact>
              <Fact label="Spins">{formatCount(sessionSpinCount)}</Fact>
              <Fact label={t('Umsatz', 'Wagered')}>{formatUsd(sessionWageredUsd)}</Fact>
              <Fact label={t('Gewonnen', 'Won')}>{formatUsd(sessionPayoutUsd)}</Fact>
              <Fact label={t('Bester Spin', 'Best spin')}>{sessionBestMulti > 0 ? formatMulti(sessionBestMulti) : '–'}</Fact>
            </dl>
          </section>
        )}

        <section className="kit-panel" aria-label={t('Regeln', 'Rules')}>
          <div className="kit-head">
            <h2>{t('Welcher Slot bei welchem Guthaben', 'Which slot at which balance')}</h2>
            <button type="button" className="pult-btn" onClick={addRule} disabled={isRunning}>{t('Regel hinzufügen', 'Add rule')}</button>
          </div>
          <p className="kit-note" style={{ marginBottom: 10 }}>{t('Es gilt die höchste Schwelle, die dein Guthaben erreicht. Gespielt wird die kleinste Einsatzstufe ab dem eingetragenen Betrag.', 'The highest threshold your balance reaches applies. The slot plays its lowest stake level from the amount you enter.')}</p>
          {rules.length === 0 ? <p className="kit-empty">{t('Noch keine Regel. Füg eine hinzu, um zu starten.', 'No rules yet. Add one to start.')}</p> : (
            <div className="kit-scroll">
              <table className="kit-table">
                <thead>
                  <tr>
                    <th>{t('Ab Guthaben ($)', 'From balance ($)')}</th>
                    <th className="is-left" style={{ width: '45%' }}>Slot</th>
                    <th>{t('Einsatz ab ($)', 'Stake from ($)')}</th>
                    <th title={t('Danach gilt die nächstniedrigere Regel', 'After that the next lower rule applies')}>{t('Höchstens Spins', 'Max spins')}</th>
                    <th><span className="sr-only">{t('Löschen', 'Delete')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => (
                    <tr key={rule.id} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) sortRules() }} className={isRunning && activeRule?.id === rule.id ? 'is-live' : undefined}>
                      <td><Num of={[rule.thresholdUsd, (thresholdUsd) => updateRule(rule.id, { thresholdUsd })]} decimals label={t('Ab welchem Guthaben in Dollar', 'From which balance in dollars')} disabled={isRunning} /></td>
                      <td className="is-left">
                        <RuleSlotField slots={webSlots} slug={rule.slotSlug} disabled={isRunning} onChange={(slotSlug) => updateRule(rule.id, { slotSlug })} />
                        {isRunning && activeRule?.id === rule.id && <small>{t(`Spielt gerade mit ${formatUsd(activeRule.betUsd)}`, `Playing now at ${formatUsd(activeRule.betUsd)}`)}</small>}
                      </td>
                      <td><Num of={[rule.betUsd, (betUsd) => updateRule(rule.id, { betUsd })]} decimals min={0.01} label={t('Einsatz in Dollar', 'Stake in dollars')} disabled={isRunning} /></td>
                      <td><Num of={[rule.maxSpins ?? 0, (n) => updateRule(rule.id, { maxSpins: n || null })]} placeholder="∞" label={t('Höchstens so viele Spins', 'At most this many spins')} disabled={isRunning} /></td>
                      <td><button type="button" className="pult-btn is-quiet" onClick={() => deleteRule(rule.id)} disabled={isRunning}>{t('Löschen', 'Delete')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {logs.length > 0 && (
          <section className="kit-panel" aria-label={t('Protokoll', 'Log')}>
            <div className="kit-head"><h2>{t('Protokoll', 'Log')}</h2></div>
            <pre className="kit-log kit-scroll">{[...logs].reverse().join('\n')}</pre>
          </section>
        )}
      </div>

      <aside className="kit-panel kit-side pult-settings" aria-label={t('Einstellungen der Regeln', 'Rule settings')}>
        <div className="kit-go">
          {isRunning
            ? <button type="button" className="pult-btn is-hot" onClick={handleStop}>{t('Regeln stoppen', 'Stop rules')}</button>
            : <button type="button" className="pult-btn is-primary" onClick={handleStart} disabled={!accessToken || !ready}>{t('Regeln starten', 'Start rules')}</button>}
        </div>
        {!isRunning && !ready && rules.length > 0 && <p>{t('Jede Regel braucht einen Slot.', 'Every rule needs a slot.')}</p>}

        <section>
          <h3>{t('Währung', 'Currency')}</h3>
          <div className="pult-set-pair">
            <CurrencyPick of={[effectiveConfig.sourceCurrency, (code) => setConfig((c) => ({ ...c, sourceCurrency: code, ...(isEuGoldCoins ? { targetCurrency: code } : {}) }))]} groups={currencyGroups.source} label={t('Konto', 'Account')} disabled={isRunning} />
            {!isEuGoldCoins && <CurrencyPick of={[effectiveConfig.targetCurrency, (code) => setConfig((c) => ({ ...c, targetCurrency: code }))]} groups={currencyGroups.target} label={t('Im Spiel', 'In game')} disabled={isRunning} />}
          </div>
        </section>

        <section>
          <h3>{t('Stoppen, wenn', 'Stop when')}</h3>
          {stopRow('stopLossUsd', t('Guthaben unter', 'Balance below'), '$', 1, { decimals: true })}
          {stopRow('takeProfitUsd', t('Guthaben erreicht', 'Balance reaches'), '$', 50, { decimals: true })}
          {stopRow('maxTotalSpins', t('Insgesamt', 'In total'), 'Spins', 1000, { min: 1 })}
          {stopRow('maxRuntimeMinutes', t('Laufzeit', 'Run time'), 'min', 60, { min: 1 })}
          {stopRow('maxLosingStreak', t('Verluste in Folge', 'Losses in a row'), '', 50, { min: 1 })}
          {stopRow('stopOnMultiplier', t('Treffer ab', 'Hit from'), '×', 100, { decimals: true, min: 1 })}
        </section>

        <details>
          <summary>{t('Prüfung und Datei', 'Checks and file')}</summary>
          <Row label={t('Regeln prüfen alle', 'Check rules every')} unit="s" title={t('Gespielt wird dazwischen durchgehend', 'Play continues in between')}><Num of={[config.scanIntervalSec, (scanIntervalSec) => setConfig((c) => ({ ...c, scanIntervalSec }))]} min={2} max={120} label={t('Abstand in Sekunden', 'Interval in seconds')} disabled={isRunning} /></Row>
          <div className="pult-set-actions">
            <button type="button" className="pult-btn" onClick={saveJsonFile}>{t('Regeln speichern', 'Save rules')}</button>
            <button type="button" className="pult-btn" onClick={() => fileInputRef.current?.click()} disabled={isRunning}>{t('Regeln laden', 'Load rules')}</button>
          </div>
          <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={onPickJsonFile} />
        </details>
      </aside>
    </div>
  )
})
