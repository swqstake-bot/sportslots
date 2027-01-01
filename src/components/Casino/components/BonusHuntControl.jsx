/**
 * Bonus Hunt – mehrere Slots nacheinander spielen bis jeder Bonus bekommt.
 * Nutzt gleiche Währung/Einsatz für alle.
 */
import { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { useWorkspaceSessionStatus } from '../../../hooks/useWorkspaceSessionStatus'
import { useRunControl } from '../../../engine/runControls'
import { getProvider } from '../api/providers'
import { getImpliedScatterLevel } from '../api/providers/hacksaw'
import { ALL_CURRENCIES, filterCurrenciesByProvider, buildSelectableCurrencyOptions, groupSelectableCurrencyOptions, pickDefaultCurrency } from '../constants/currencies'
import { fetchSupportedCurrencies, fetchCurrencyRates } from '../api/stakeChallenges'
import { formatBetLabel, toMinor, toUnits } from '../utils/formatAmount'
import { isUsdLikeCurrency } from '../utils/currencyMeta'
import { convertMinorToUsdMajor } from '../utils/monetaryContract'
import { convertMinorAmount, stakeForSlot } from '../utils/huntStake'
import { hasStakeRate, missingRateMessage } from '../../../utils/stakeRate'
import { getT, useT } from '../../../i18n/useT'
import { getEffectiveBetAmount } from '../constants/bet'
import { useUserStore } from '../../../store/userStore'
import { useStakeSiteStore } from '../../../store/stakeSiteStore'
import SlotSlider from './SlotSlider'
import { parseBetResponse } from '../utils/parseBetResponse'
import { FS_GAMBLE_DEFAULT_TARGET, FS_GAMBLE_TARGETS, isFsGambleWon, normalizeFsGambleTarget, supportsFsGamble } from '../utils/pragmaticFsGamble'
import { startThirdPartySession } from '../api/stake'
import { isSlotNoExtraBet } from '../utils/slotExtraBetMemory'
import { loadHasBonusSlugs, toggleHasBonusSlug, clearHasBonusSlugs } from '../utils/slotSets'
import { notifyBonusHit } from '../utils/notifications'
import { saveBonusLog, isSaveBonusLogsEnabled, setSaveBonusLogsEnabled, exportBonusLogsAsFile, clearBonusLogs } from '../utils/apiLogger'
import { saveSlotSpinSample, saveBonusSpinSample, saveUndetectedHighWinSample } from '../utils/slotSpinSamples'
import { subscribeToHouseBets } from '../api/stakeRealtimeFacade'
import { PROVIDERS as PROVIDERS_META } from '../constants/providers'
import { houseBetSlugMatchesSessionSlug } from '../utils/slotSlugMatching'
import { emitCasinoBetAdded } from '../utils/casinoBetEvents'
import { createEventEnvelope, generateCorrelationId } from '../../../utils/eventEnvelope'
import { publishRealtimeEvent } from '../../../services/realtimeBus'
import { entryUsdMajors } from '../utils/casinoStatsEngine'
import { readStorageJson, writeStorageJson } from '../utils/storageRegistry'
import { HuntResults } from './bonusHunt/HuntResults'
import { HuntSlotPicker } from './bonusHunt/HuntSlotPicker'
import { hasFoundBonus, openHuntSlugs } from './bonusHunt/huntState'
import { Check, CurrencyPick, Fact, Num, Row } from '../../Pult/kit'
import { useSampled } from '../../Pult/useSampled'
import { formatMulti, formatNet, formatUsd, netTone } from '../../Pult/pultFormat'
import { useCasinoBetListReset } from '../utils/casinoBetSession'

/** Auswahl, solange die echten Stufen unbekannt sind. Jeder Slot spielt höchstens den gewählten Einsatz. */
const COMMON_BET_LEVELS = [10, 20, 40, 60, 80, 100, 200, 400, 600, 1000, 2000, 5000, 10000]
/** Bis 1.0.360 stand hier für alle, die nie einen Einsatz gewählt haben, 110 €. */
const OLD_DEFAULT_BET = 11000
const HUNT_SLOTS_KEY = 'slotbot_bonus_hunt_slots'
const BONUS_HUNT_DEBUG = typeof window !== 'undefined' && window.localStorage?.getItem('bonus_hunt_debug') === '1'
const CLOUDFLARE_RETRY_WAIT_MS = 5000
const CLOUDFLARE_MAX_RETRIES = 3
const GENERIC_RETRY_WAIT_MS = 5000

function isCloudflareError(err) {
  const msg = (err?.message || '').toLowerCase()
  return msg.includes('just a moment') || msg.includes('cloudflare') || msg.includes('html statt json')
}

function normalizeNameToken(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export default function BonusHuntControl({ slots, accessToken, initialSlugs = [], favorites = [], onSlotSetsChanged }) {
  const t = useT()
  // Eigene Auswahl: Slots für die Jagd erscheinen nicht als Kacheln unter „Slots“ und umgekehrt.
  const [selectedSlugs, setSelectedSlugs] = useState(() => readStorageJson(HUNT_SLOTS_KEY, null) ?? [...new Set(initialSlugs)])
  useEffect(() => { writeStorageJson(HUNT_SLOTS_KEY, selectedSlugs) }, [selectedSlugs])
  const [sourceCurrency, setSourceCurrency] = useState('usdc')
  const [targetCurrency, setTargetCurrency] = useState('eur')
  /** { minor, currency }; null = nie gewählt, dann spielt jeder Slot seine kleinste Stufe. */
  const [stake, setStake] = useState(null)
  const [huntBetLevels, setHuntBetLevels] = useState(COMMON_BET_LEVELS)
  const [extraBet, setExtraBet] = useState(false)
  const [maxSpinsPerSlot, setMaxSpinsPerSlot] = useState(0)
  const [maxLossUsd, setMaxLossUsd] = useState(0)
  const [stopOnMulti, setStopOnMulti] = useState(false)
  const [stopOnMultiplier, setStopOnMultiplier] = useState(10)
  const [minScatterForStop, setMinScatterForStop] = useState(0) // 0=Jeder Bonus, 3/4/5=nur mind. X Scatter
  const [gambleOption, setGambleOption] = useState(false) // false=collect, true=gamble
  /** Nur Power of Merlin/Thor: Freispiele bis zu dieser Anzahl gamblen, wenn „Gamble“ an ist. */
  const [fsGambleTarget, setFsGambleTarget] = useState(FS_GAMBLE_DEFAULT_TARGET)
  const [sessionRefreshSpins, setSessionRefreshSpins] = useState(0)
  const [parallelHuntEnabled, setParallelHuntEnabled] = useState(false)
  const [maxParallelSlots, setMaxParallelSlots] = useState(3)
  const [isRunning, setIsRunning] = useState(false)
  const [error, setError] = useState('')
  useWorkspaceSessionStatus('bonus-hunt', {
    source: 'bonus-hunt', label: 'Bonus Hunt', state: isRunning ? 'running' : error ? 'error' : null,
    currency: sourceCurrency, destination: { view: 'casino', casinoMode: 'bonushunt' },
  })
  const [huntState, setHuntState] = useState({})
  const [betHistory, setBetHistory] = useState([])
  const clearHuntBetHistory = useCallback(() => setBetHistory([]), [])
  useCasinoBetListReset(clearHuntBetHistory)
  const [currentBalance, setCurrentBalance] = useState(null)
  const [currencyCode, setCurrencyCode] = useState(null)
  const [currencyRates, setCurrencyRates] = useState({})
  const [saveBonusLogs, setSaveBonusLogs] = useState(isSaveBonusLogsEnabled())
  const cancelRef = useRef(false)
  const [hasBonusSlugs, setHasBonusSlugs] = useState(() => new Set(loadHasBonusSlugs()))
  const [wheelOpenedSlugs, setWheelOpenedSlugs] = useState(() => new Set())
  const [autoOpenGame, setAutoOpenGame] = useState(true)
  const [lastWheelWinner, setLastWheelWinner] = useState(null)
  const [bonusOpeningResults, setBonusOpeningResults] = useState({})
  const [loggerUpdateSignal, setLoggerUpdateSignal] = useState(0)
  const [huntStartBalanceMinorSnapshot, setHuntStartBalanceMinorSnapshot] = useState(null)
  const [firstOpeningBalanceMinor, setFirstOpeningBalanceMinor] = useState(null)
  const HUNT_SETTINGS_STORAGE_KEY = 'slotbot_bonus_hunt_settings_v2'
  const pendingSpinsRef = useRef([])
  const recentHouseBetsRef = useRef([])
  const recentLoggerBetsRef = useRef([])
  const houseBetSubRef = useRef(null)
  const loggerBetSubRef = useRef(null)
  const popupOpeningsRef = useRef(new Map())
  const bonusResolveTimersRef = useRef(new Map())
  const latestBetHistoryRef = useRef([])
  const latestBonusOpeningResultsRef = useRef({})
  const huntStartBalanceMinorSnapshotRef = useRef(null)
  const huntCorrelationIdRef = useRef('')

  const emitHuntRuntimeEvent = useCallback((eventSource, payload = {}) => {
    const corr = huntCorrelationIdRef.current || generateCorrelationId('hunt')
    huntCorrelationIdRef.current = corr
    const envelope = createEventEnvelope(eventSource, payload, corr)
    publishRealtimeEvent(eventSource, payload, corr)
    try {
      window.dispatchEvent(new CustomEvent('sportslots-hunt-runtime', { detail: envelope }))
    } catch (_) {}
  }, [])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HUNT_SETTINGS_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed?.sourceCurrency) setSourceCurrency(String(parsed.sourceCurrency).toLowerCase())
      if (parsed?.targetCurrency) setTargetCurrency(String(parsed.targetCurrency).toLowerCase())
      const savedCurrency = String(parsed?.targetCurrency || 'eur').toLowerCase()
      if (Number(parsed?.stake?.minor) > 0 && parsed.stake.currency) setStake({ minor: Number(parsed.stake.minor), currency: String(parsed.stake.currency) })
      else if (Number(parsed?.betAmount) > 0 && Number(parsed.betAmount) !== OLD_DEFAULT_BET) setStake({ minor: Number(parsed.betAmount), currency: savedCurrency })
      if (Number.isFinite(Number(parsed?.maxSpinsPerSlot))) setMaxSpinsPerSlot(Math.max(0, Number(parsed.maxSpinsPerSlot)))
      // Die alte Grenze wurde in Cent verglichen; 50 bleibt deshalb 0,50.
      if (Number(parsed?.maxLossUsd) > 0) setMaxLossUsd(Number(parsed.maxLossUsd))
      else if (Number(parsed?.maxLossLimit) > 0) setMaxLossUsd(toUnits(Number(parsed.maxLossLimit), savedCurrency))
      if (typeof parsed?.parallelHuntEnabled === 'boolean') setParallelHuntEnabled(parsed.parallelHuntEnabled)
      if (Number.isFinite(Number(parsed?.maxParallelSlots))) setMaxParallelSlots(Math.max(1, Number(parsed.maxParallelSlots)))
      if (Number.isFinite(Number(parsed?.sessionRefreshSpins))) setSessionRefreshSpins(Math.max(0, Number(parsed.sessionRefreshSpins)))
      if (typeof parsed?.autoOpenGame === 'boolean') setAutoOpenGame(parsed.autoOpenGame)
      if (normalizeFsGambleTarget(parsed?.fsGambleTarget)) setFsGambleTarget(normalizeFsGambleTarget(parsed.fsGambleTarget))
    } catch (_) {}
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(HUNT_SETTINGS_STORAGE_KEY, JSON.stringify({
        sourceCurrency,
        targetCurrency,
        stake,
        maxSpinsPerSlot,
        maxLossUsd,
        parallelHuntEnabled,
        maxParallelSlots,
        sessionRefreshSpins,
        autoOpenGame,
        fsGambleTarget,
      }))
    } catch (_) {}
  }, [sourceCurrency, targetCurrency, stake, maxSpinsPerSlot, maxLossUsd, parallelHuntEnabled, maxParallelSlots, sessionRefreshSpins, autoOpenGame, fsGambleTarget])

  useEffect(() => {
    if (!accessToken) return
    fetchCurrencyRates(accessToken).then(setCurrencyRates).catch(() => setCurrencyRates({}))
  }, [accessToken])



  const selectedSlots = slots.filter((s) => selectedSlugs.includes(s.slug))
  const [supportedCurrencies, setSupportedCurrencies] = useState(ALL_CURRENCIES)
  useEffect(() => {
    if (!accessToken) {
      setSupportedCurrencies(ALL_CURRENCIES)
      return
    }
    let cancelled = false
    fetchSupportedCurrencies(accessToken)
      .then((list) => {
        if (cancelled) return
        const mapped = (list || []).map((c) => ({ value: c, label: c.toUpperCase() }))
        setSupportedCurrencies(mapped.length ? mapped : ALL_CURRENCIES)
      })
      .catch(() => {
        if (cancelled) return
        setSupportedCurrencies(ALL_CURRENCIES)
      })
    return () => { cancelled = true }
  }, [accessToken])
  const preferredSite = useStakeSiteStore((s) => s.preferredSite)
  const isEuGoldCoins = preferredSite === 'eu'
  const availableCurrencies = useUserStore((s) => s.availableCurrencies)
  const walletBalances = useUserStore((s) => s.balances)

  const sourceCurrencies = useMemo(() => {
    const owned = availableCurrencies?.length ? availableCurrencies : Object.keys(walletBalances || {})
    if (preferredSite === 'eu') {
      return buildSelectableCurrencyOptions({ site: 'eu', ownedCodes: owned })
    }
    return buildSelectableCurrencyOptions({ site: 'com', ownedCodes: owned })
  }, [preferredSite, availableCurrencies, walletBalances])

  const targetCurrencies = useMemo(() => {
    if (preferredSite === 'eu') return sourceCurrencies
    const providerFiltered = selectedSlots.length
      ? (filterCurrenciesByProvider(supportedCurrencies, selectedSlots) || supportedCurrencies)
      : supportedCurrencies
    return buildSelectableCurrencyOptions({
      site: 'com',
      ownedCodes: null,
      baseList: providerFiltered,
    })
  }, [preferredSite, sourceCurrencies, supportedCurrencies, selectedSlots])

  const { crypto: sourceCryptoOpts, fiat: sourceFiatOpts, goldCoins: goldOpts } = useMemo(
    () => groupSelectableCurrencyOptions(sourceCurrencies),
    [sourceCurrencies]
  )
  const { crypto: targetCryptoOpts, fiat: targetFiatOpts } = useMemo(
    () => groupSelectableCurrencyOptions(targetCurrencies),
    [targetCurrencies]
  )

  // Stake.eu: one wallet — source and target are the same.
  const sessionSource = sourceCurrency
  const sessionTarget = isEuGoldCoins ? sourceCurrency : targetCurrency

  useEffect(() => {
    if (selectedSlots.length === 0 && preferredSite !== 'eu') return
    if (preferredSite === 'eu') {
      setSourceCurrency((prev) => {
        const next = pickDefaultCurrency(sourceCurrencies, prev, preferredSite)
        setTargetCurrency(next)
        return next
      })
      return
    }
    setSourceCurrency((prev) => pickDefaultCurrency(sourceCurrencies, prev, preferredSite))
    setTargetCurrency((prev) => pickDefaultCurrency(targetCurrencies, prev, preferredSite))
  }, [selectedSlugs.join(','), slots?.length ?? 0, supportedCurrencies.length, preferredSite, sourceCurrencies, targetCurrencies])

  const wantedStake = useMemo(
    () => (stake ? convertMinorAmount(stake.minor, stake.currency, sessionTarget, currencyRates) : null),
    [stake, sessionTarget, currencyRates]
  )
  const stakeOptions = useMemo(
    () => (wantedStake && !huntBetLevels.includes(wantedStake) ? [...huntBetLevels, wantedStake].sort((a, b) => a - b) : huntBetLevels),
    [huntBetLevels, wantedStake]
  )

  // Die Auswahl zeigt die Stufen des ersten Slots. Der gewählte Einsatz bleibt dabei stehen.
  const firstSlot = selectedSlots[0]
  useEffect(() => {
    if (!accessToken || isRunning) return
    const provider = firstSlot ? getProvider(firstSlot.providerId) : null
    const known = firstSlot?.betLevels?.length ? firstSlot.betLevels : COMMON_BET_LEVELS
    if (!provider?.startSession) {
      setHuntBetLevels(known)
      return
    }
    let cancelled = false
    provider.startSession(accessToken, firstSlot.slug, sessionSource, sessionTarget)
      .then((session) => { if (!cancelled) setHuntBetLevels(session?.betLevels?.length ? session.betLevels : known) })
      .catch(() => { if (!cancelled) setHuntBetLevels(known) })
    return () => { cancelled = true }
  }, [accessToken, isRunning, firstSlot?.slug, sessionSource, sessionTarget])

  const handleToggleHasBonus = (slug) => {
    if (isRunning) return
    toggleHasBonusSlug(slug)
    setHasBonusSlugs(new Set(loadHasBonusSlugs()))
  }

  const handleUncheckAllBonus = () => {
    if (isRunning) return
    if (!window.confirm(t('Die Markierung „hat Bonus“ bei allen Slots lösen?', 'Clear the “has bonus” mark on all slots?'))) return
    clearHasBonusSlugs()
    setHasBonusSlugs(new Set())
  }

  const handleToggleBonusLogs = (checked) => {
    setSaveBonusLogs(checked)
    setSaveBonusLogsEnabled(checked)
  }

  const slotMatchesGame = useCallback((slotSlug, gameSlug) => houseBetSlugMatchesSessionSlug(gameSlug, slotSlug), [])
  const slotNameBySlug = useMemo(() => {
    const map = new Map()
    for (const s of slots || []) {
      if (s?.slug) map.set(String(s.slug), String(s.name || s.slug))
    }
    return map
  }, [slots])

  useEffect(() => {
    let cancelled = false
    const startLoggerStream = async () => {
      try {
        let token = accessToken
        if (!token && window.electronAPI?.getSessionToken) {
          token = await window.electronAPI.getSessionToken()
        }
        if (!token || cancelled) return
        try {
          if (loggerBetSubRef.current?.disconnect) loggerBetSubRef.current.disconnect()
        } catch (_) {}
        loggerBetSubRef.current = await subscribeToHouseBets(token, (b) => {
          const ts = Date.parse(String(b?.receivedAt || ''))
          recentLoggerBetsRef.current = [
            {
              gameSlug: String(b?.gameSlug || '').toLowerCase(),
              gameName: String(b?.gameName || '').toLowerCase(),
              amount: Number(b?.amount ?? 0),
              payout: Number(b?.payout ?? 0),
              payoutMultiplier: Number(b?.payoutMultiplier ?? 0),
              currency: String(b?.currency || '').toLowerCase(),
              ts: Number.isFinite(ts) ? ts : Date.now(),
            },
            ...recentLoggerBetsRef.current,
          ].slice(0, 500)
          const hasPendingOpenings = Object.values(latestBonusOpeningResultsRef.current || {}).some(
            (entry) => entry?.status === 'opened' || entry?.status === 'closed_pending'
          )
          if (hasPendingOpenings) setLoggerUpdateSignal((n) => n + 1)
        })
      } catch (_) {
        // Ignore background logger stream errors for Bonus Hunt panel.
      }
    }
    void startLoggerStream()
    return () => {
      cancelled = true
      try {
        if (loggerBetSubRef.current?.disconnect) loggerBetSubRef.current.disconnect()
      } catch (_) {}
      loggerBetSubRef.current = null
    }
  }, [accessToken])

  const clearResolveTimer = useCallback((slotSlug) => {
    const t = bonusResolveTimersRef.current.get(slotSlug)
    if (t) {
      clearTimeout(t)
      bonusResolveTimersRef.current.delete(slotSlug)
    }
  }, [])

  const findResolvedBonusForSlot = useCallback((slotSlug, openingMeta = null) => {
    if (!slotSlug) return null
    const latest = [...latestBetHistoryRef.current]
      .reverse()
      .find((b) => b?.slotSlug === slotSlug && b?.isBonus && b?.stoppedBonus)
    if (latest) {
      const payoutMinor = Number(latest.winAmount ?? 0)
      const wagerMinor = Number(latest.betAmount ?? 0)
      if (Number.isFinite(payoutMinor) && payoutMinor > 0 && Number.isFinite(wagerMinor) && wagerMinor > 0) {
        return {
          payoutMinor,
          wagerMinor,
          multiplier: payoutMinor / wagerMinor,
        }
      }
    }

    // Resolve opened bonus rounds from the same stream used by the Game Logger.
    const openedTs = Date.parse(String(openingMeta?.openedAt || ''))
    const closedTs = Date.parse(String(openingMeta?.closedAt || ''))
    const now = Date.now()
    const fromTs = Number.isFinite(openedTs) ? openedTs - 15000 : now - 10 * 60 * 1000
    const toTs = Number.isFinite(closedTs) ? closedTs + 120000 : now + 120000
    const slotName = String(openingMeta?.slotName || slotNameBySlug.get(slotSlug) || slotSlug)
    const slotNameNorm = normalizeNameToken(slotName)
    const candidates = recentLoggerBetsRef.current
      .filter((lb) => {
        if (slotMatchesGame(slotSlug, lb?.gameSlug)) return true
        const gameNameNorm = normalizeNameToken(lb?.gameName || '')
        if (!slotNameNorm || !gameNameNorm) return false
        return (
          gameNameNorm === slotNameNorm ||
          gameNameNorm.includes(slotNameNorm) ||
          slotNameNorm.includes(gameNameNorm)
        )
      })
      .filter((lb) => {
        const ts = Number(lb?.ts || 0)
        if (!Number.isFinite(ts) || ts <= 0) return true
        return ts >= fromTs && ts <= toTs
      })
      .map((lb) => {
        const curr = String(lb?.currency || targetCurrency || sourceCurrency || 'usdc').toLowerCase()
        const amountMajor = Number(lb?.amount || 0)
        const payoutMajor = Number(lb?.payout || 0)
        const payoutMultiplier = Number(lb?.payoutMultiplier || 0)
        const wagerMinor = amountMajor > 0 ? toMinor(amountMajor, curr) : 0
        let payoutMinor = payoutMajor > 0 ? toMinor(payoutMajor, curr) : 0
        if (payoutMinor <= 0 && wagerMinor > 0 && Number.isFinite(payoutMultiplier) && payoutMultiplier > 0) {
          payoutMinor = Math.round(wagerMinor * payoutMultiplier)
        }
        const multiplier = wagerMinor > 0
          ? (Number.isFinite(payoutMultiplier) && payoutMultiplier > 0 ? payoutMultiplier : payoutMinor / wagerMinor)
          : 0
        return {
          payoutMinor,
          wagerMinor,
          multiplier,
          ts: Number(lb?.ts || 0),
        }
      })
      .filter((x) => x.payoutMinor > 0)
      .sort((a, b) => {
        const byTs = (Number(b.ts) || 0) - (Number(a.ts) || 0)
        if (byTs !== 0) return byTs
        return Number(b.payoutMinor || 0) - Number(a.payoutMinor || 0)
      })
    if (candidates.length > 0) {
      const best = candidates[0]
      const wagerMinor = best.wagerMinor > 0 ? best.wagerMinor : Number(latest?.betAmount || 0)
      return {
        payoutMinor: best.payoutMinor,
        wagerMinor,
        multiplier: best.multiplier > 0 ? best.multiplier : (wagerMinor > 0 ? best.payoutMinor / wagerMinor : 0),
      }
    }
    return null
  }, [slotMatchesGame, slotNameBySlug, sourceCurrency, targetCurrency])

  const applyResolvedOpening = useCallback((slotSlug, resolved) => {
    if (!slotSlug || !resolved) return false
    clearResolveTimer(slotSlug)
    setBonusOpeningResults((prev) => {
      const current = prev[slotSlug] || { slotSlug }
      return {
        ...prev,
        [slotSlug]: {
          ...current,
          status: 'resolved',
          payoutMinor: resolved.payoutMinor,
          wagerMinor: resolved.wagerMinor,
          multiplier: resolved.multiplier,
          resolvedAt: new Date().toISOString(),
        },
      }
    })
    return true
  }, [clearResolveTimer])

  const tryResolveOpeningResult = useCallback(async (slotSlug, openingMeta = null, retry = 0, maxRetry = 18) => {
    if (!slotSlug) return false
    const resolved = findResolvedBonusForSlot(slotSlug, openingMeta)
    if (resolved) {
      return applyResolvedOpening(slotSlug, resolved)
    }
    if (retry >= maxRetry) return false
    clearResolveTimer(slotSlug)
    const timeout = setTimeout(() => {
      void tryResolveOpeningResult(slotSlug, openingMeta, retry + 1, maxRetry)
    }, 900)
    bonusResolveTimersRef.current.set(slotSlug, timeout)
    return false
  }, [applyResolvedOpening, clearResolveTimer, findResolvedBonusForSlot])

  const openBonusGamePopup = useCallback(async (slot, trigger = 'manual') => {
    if (!slot?.slug) return
    const latestKnownBalanceMinor = (() => {
      if (currentBalance != null && Number.isFinite(Number(currentBalance))) return Number(currentBalance)
      const latestWithBalance = [...(latestBetHistoryRef.current || [])].reverse().find((b) => b?.balance != null)
      if (latestWithBalance?.balance != null && Number.isFinite(Number(latestWithBalance.balance))) {
        return Number(latestWithBalance.balance)
      }
      return null
    })()
    setFirstOpeningBalanceMinor((prev) => {
      if (prev != null) return prev
      if (latestKnownBalanceMinor != null) return latestKnownBalanceMinor
      if (huntStartBalanceMinorSnapshotRef.current != null) return Number(huntStartBalanceMinorSnapshotRef.current)
      return null
    })
    const slug = slot.slug
    const slotName = slot.name || slot.slug
    const openedAt = new Date().toISOString()
    setBonusOpeningResults((prev) => ({
      ...prev,
      [slug]: {
        ...(prev[slug] || {}),
        slotSlug: slug,
        slotName,
        openedAt,
        status: prev[slug]?.status === 'resolved' ? 'resolved' : 'opened',
        trigger,
      },
    }))
    if (!window.electronAPI?.openSlotPopup) return
    try {
      const launchSession = await startThirdPartySession(accessToken, slug, sessionSource, sessionTarget)
      const launchUrl =
        typeof launchSession?.config === 'string'
          ? launchSession.config
          : launchSession?.config?.url || ''
      const res = await window.electronAPI.openSlotPopup({
        slug,
        locale: 'en',
        sourceCurrency: sessionSource,
        targetCurrency: sessionTarget,
        launchUrl,
      })
      if (res?.ok && res?.popupId) {
        popupOpeningsRef.current.set(res.popupId, { slotSlug: slug, slotName, openedAt })
        setBonusOpeningResults((prev) => ({
          ...prev,
          [slug]: {
            ...(prev[slug] || {}),
            slotSlug: slug,
            slotName,
            openedAt,
            popupId: res.popupId,
            status: prev[slug]?.status === 'resolved' ? 'resolved' : 'opened',
            trigger,
          },
        }))
      }
    } catch (_) {
      // Ignore popup open errors; opening can be retried manually.
    }
  }, [accessToken, currentBalance, sessionSource, sessionTarget])

  useEffect(() => {
    latestBetHistoryRef.current = betHistory
    latestBonusOpeningResultsRef.current = bonusOpeningResults
    const unresolved = Object.values(bonusOpeningResults).filter((entry) => entry?.status === 'closed_pending')
    if (unresolved.length === 0) return
    unresolved.forEach((entry) => {
      if (entry?.slotSlug) void tryResolveOpeningResult(entry.slotSlug, entry, 0, 18)
    })
  }, [betHistory, bonusOpeningResults, tryResolveOpeningResult])

  useEffect(() => {
    if (!loggerUpdateSignal) return
    const unresolved = Object.values(latestBonusOpeningResultsRef.current || {}).filter(
      (entry) => entry?.status === 'opened' || entry?.status === 'closed_pending'
    )
    if (unresolved.length === 0) return
    unresolved.forEach((entry) => {
      if (entry?.slotSlug) void tryResolveOpeningResult(entry.slotSlug, entry, 0, 6)
    })
  }, [loggerUpdateSignal, tryResolveOpeningResult])

  useEffect(() => {
    if (!window.electronAPI?.onSlotPopupClosed) return
    const unsub = window.electronAPI.onSlotPopupClosed((payload) => {
      const popupId = payload?.popupId
      const fromMap = popupId ? popupOpeningsRef.current.get(popupId) : null
      const slotSlug = fromMap?.slotSlug || payload?.slug
      if (!slotSlug) return
      const closedAt = payload?.closedAt || new Date().toISOString()
      setBonusOpeningResults((prev) => {
        const current = prev[slotSlug] || { slotSlug, slotName: fromMap?.slotName || slotSlug }
        if (current.status === 'resolved') return prev
        return {
          ...prev,
          [slotSlug]: {
            ...current,
            slotSlug,
            slotName: current.slotName || fromMap?.slotName || slotSlug,
            popupId: current.popupId || popupId,
            closedAt,
            status: 'closed_pending',
          },
        }
      })
      if (popupId) popupOpeningsRef.current.delete(popupId)
      void tryResolveOpeningResult(slotSlug, { ...fromMap, closedAt }, 0, 18)
    })
    return () => {
      if (typeof unsub === 'function') unsub()
    }
  }, [tryResolveOpeningResult])

  async function runHunt(slugsToRun = null) {
    const slugs = slugsToRun ?? selectedSlugs
    const slugsFiltered = slugs.filter((slug) => !hasBonusSlugs.has(slug))
    const toRun = slugsFiltered
      .map((slug) => slots.find((s) => s.slug === slug))
      .filter(Boolean)

    if (toRun.length === 0) {
      setError(slugs.length > 0
        ? getT()('Alle gewählten Slots sind mit „hat Bonus“ markiert.', 'All selected slots are marked as “has bonus”.')
        : getT()('Wähle mindestens einen Slot.', 'Select at least one slot.'))
      return
    }
    let rates = currencyRates
    const needsRate = maxLossUsd > 0 || (stake && stake.currency !== sessionTarget)
    cancelRef.current = false
    setIsRunning(true)
    setError('')
    if (needsRate && !hasStakeRate(sessionTarget, rates)) {
      rates = await fetchCurrencyRates(accessToken).catch(() => ({}))
      setCurrencyRates(rates)
      if (!hasStakeRate(sessionTarget, rates)) {
        setError(missingRateMessage(sessionTarget))
        setIsRunning(false)
        return
      }
    }
    const huntStake = stake ? convertMinorAmount(stake.minor, stake.currency, sessionTarget, rates) : null
    const maxLossMinor = maxLossUsd > 0 ? convertMinorAmount(toMinor(maxLossUsd, 'usd'), 'usd', sessionTarget, rates) : 0
    if (cancelRef.current) {
      setIsRunning(false)
      return
    }
    huntCorrelationIdRef.current = generateCorrelationId('hunt')
    emitHuntRuntimeEvent('hunt.start', {
      slots: toRun.map((s) => s.slug),
      parallel: !!parallelHuntEnabled,
      maxParallelSlots,
      sourceCurrency,
      targetCurrency,
      betAmount: wantedStake,
    })

    setWheelOpenedSlugs(new Set())
    setLastWheelWinner(null)
    setBonusOpeningResults({})
    const huntStartSnapshot = (() => {
      if (currentBalance != null && Number.isFinite(Number(currentBalance))) return Number(currentBalance)
      const latestWithBalance = [...(latestBetHistoryRef.current || [])].reverse().find((b) => b?.balance != null)
      if (latestWithBalance?.balance != null && Number.isFinite(Number(latestWithBalance.balance))) {
        return Number(latestWithBalance.balance)
      }
      return null
    })()
    setHuntStartBalanceMinorSnapshot(huntStartSnapshot)
    huntStartBalanceMinorSnapshotRef.current = huntStartSnapshot
    setFirstOpeningBalanceMinor(null)
    setBetHistory([])
    setCurrentBalance(null)
    setCurrencyCode(null)
    pendingSpinsRef.current = []
    recentHouseBetsRef.current = []
    recentLoggerBetsRef.current = []
    popupOpeningsRef.current = new Map()
    bonusResolveTimersRef.current.forEach((t) => clearTimeout(t))
    bonusResolveTimersRef.current.clear()
    try {
      if (houseBetSubRef.current?.disconnect) houseBetSubRef.current.disconnect()
    } catch (_) {}
    houseBetSubRef.current = await subscribeToHouseBets(accessToken, (b) => {
      const gameSlug = String(b?.gameSlug || '').toLowerCase()
      const hbCurrency = (b?.currency || '').toLowerCase()
      const target = (targetCurrency || 'eur').toLowerCase()
      const source = (sourceCurrency || 'usdc').toLowerCase()
      if (hbCurrency && hbCurrency !== target && hbCurrency !== source) {
        if (BONUS_HUNT_DEBUG) console.log('[BH houseBet] skip currency', { hbCurrency, target, source })
        return
      }
      const curr = hbCurrency || target
      const rawAmount = Number(b?.amount) || 0
      const rawPayout = Number(b?.payout) ?? 0
      if (!gameSlug || rawAmount <= 0) return
      const amountAsMinor = rawAmount < 500 ? toMinor(rawAmount, curr) : rawAmount
      const pending = pendingSpinsRef.current
      const tol = (v) => Math.max(1, Math.abs(v) * 0.08)
      const targetRate = isUsdLikeCurrency(target) ? 1 : Number(rates[target] || 0)
      const toUsdFromTarget = (minor) => toUnits(minor, target) * targetRate
      const hbRate = isUsdLikeCurrency(curr) ? 1 : Number(rates[curr] || 0)
      // If we cannot value one side in USD, skip cross-currency matching to avoid false 0-valued comparisons.
      if ((curr !== target) && (targetRate <= 0 || hbRate <= 0)) return
      const stakeSendsMajor = rawAmount < 500
      const amountTargetMinor =
        curr === target
          ? (stakeSendsMajor ? toMinor(rawAmount, curr) : rawAmount)
          : (() => {
              const amountUsd = stakeSendsMajor ? rawAmount * hbRate : toUnits(rawAmount, curr) * hbRate
              const targetMajor = targetRate > 0 ? amountUsd / targetRate : 0
              return toMinor(targetMajor, target)
            })()
      const rawAmountUsd = hbRate > 0 ? (rawAmount < 500 ? rawAmount * hbRate : toUnits(rawAmount, curr) * hbRate) : 0
      const amountMatches = (p) => {
        const m1 = Math.abs(p.effectiveBet - rawAmount) <= tol(rawAmount)
        const m2 = Math.abs(p.effectiveBet - amountAsMinor) <= tol(amountAsMinor)
        const m3 = p.baseBet != null && Math.abs(p.baseBet - rawAmount) <= tol(rawAmount)
        const m4 = p.baseBet != null && Math.abs(p.baseBet - amountAsMinor) <= tol(amountAsMinor)
        const effUsd = toUsdFromTarget(p.effectiveBet)
        const usdTol = (u) => Math.max(0.01, Math.abs(u) * 0.55)
        const m5 = rawAmount < 500 && hbRate > 0 && targetRate > 0 && Math.abs(effUsd - rawAmountUsd) <= usdTol(rawAmountUsd)
        const m6 = p.baseBet != null && rawAmount < 500 && hbRate > 0 && targetRate > 0 && Math.abs(toUsdFromTarget(p.baseBet) - rawAmountUsd) <= usdTol(rawAmountUsd)
        const ok = m1 || m2 || m3 || m4 || m5 || m6
        if (BONUS_HUNT_DEBUG && pending.length > 0) {
          console.log('[BH houseBet] amountMatch', { effectiveBet: p.effectiveBet, rawAmount, rawAmountUsd, effUsd, curr, target, ok, m5, m6 })
        }
        return ok
      }
      const idx = pending.findIndex(
        (p) => slotMatchesGame(p.slotSlug, gameSlug) && amountMatches(p)
      )
      if (idx >= 0) {
        const { historyId, slotSlug, stoppedBonus } = pending[idx]
        const matchedSlot = toRun.find((s) => s.slug === slotSlug)
        const isStakeEngine = matchedSlot && (matchedSlot.providerId === 'stakeEngine' || PROVIDERS_META[matchedSlot.providerId]?.aliasOf === 'stakeEngine')
        pendingSpinsRef.current = pending.filter((_, i) => i !== idx)
        // Stake Engine: RGS liefert korrekte Daten; houseBets kann Duplikate/0x erzeugen → nicht überschreiben
        if (!isStakeEngine) {
          let payoutMinor
          if (curr === target) {
            payoutMinor = stakeSendsMajor ? toMinor(rawPayout, curr) : rawPayout
          } else {
            const payoutUsd = stakeSendsMajor ? rawPayout * hbRate : toUnits(rawPayout, curr) * hbRate
            const payoutTargetMajor = targetRate > 0 ? payoutUsd / targetRate : 0
            payoutMinor = toMinor(payoutTargetMajor, target)
          }
          if (BONUS_HUNT_DEBUG) console.log('[BH houseBet] MATCH → winUpdate', { historyId, gameSlug, rawPayout, curr, target, payoutMinor })
          setBetHistory((prev) =>
            prev.map((e) => {
              if (e.id !== historyId) return e
              // Bonus wurde nur "gesichert" (nicht ausgespielt): nie in Hunt-Win übernehmen.
              if (e.stoppedBonus) {
                const betValue = amountTargetMinor > 0 ? amountTargetMinor : e.betAmount
                const curr = String(e.currencyCode || target || targetCurrency || 'usd').toLowerCase()
                const betConv = convertMinorToUsdMajor(betValue, curr, rates || {})
                return {
                  ...e,
                  betAmount: betValue,
                  winAmount: 0,
                  betUsdSnapshotMajor: Number.isFinite(Number(betConv?.usd)) ? Number(betConv.usd) : e.betUsdSnapshotMajor,
                  winUsdSnapshotMajor: 0,
                  fxRateSnapshot: Number.isFinite(Number(betConv?.fxRate)) ? Number(betConv.fxRate) : e.fxRateSnapshot,
                }
              }
              const existing = e.winAmount ?? 0
              if (existing > 0 && payoutMinor <= 0) return e
              const betValue = amountTargetMinor > 0 ? amountTargetMinor : e.betAmount
              const curr = String(e.currencyCode || target || targetCurrency || 'usd').toLowerCase()
              const betConv = convertMinorToUsdMajor(betValue, curr, rates || {})
              const winConv = convertMinorToUsdMajor(payoutMinor, curr, rates || {})
              return {
                ...e,
                // Source of truth: actual stake from houseBets/logger stream (handles provider-specific extra-bet differences).
                betAmount: betValue,
                winAmount: payoutMinor,
                betUsdSnapshotMajor: Number.isFinite(Number(betConv?.usd)) ? Number(betConv.usd) : e.betUsdSnapshotMajor,
                winUsdSnapshotMajor: Number.isFinite(Number(winConv?.usd)) ? Number(winConv.usd) : e.winUsdSnapshotMajor,
                fxRateSnapshot: Number.isFinite(Number(betConv?.fxRate)) ? Number(betConv.fxRate) : e.fxRateSnapshot,
              }
            })
          )
          if (!stoppedBonus && payoutMinor > 0) {
            const betValue = amountTargetMinor > 0 ? amountTargetMinor : pending[idx]?.effectiveBet
            const emitCurr = String(target || targetCurrency || 'usd').toLowerCase()
            const betConv = convertMinorToUsdMajor(betValue, emitCurr, rates || {})
            const winConv = convertMinorToUsdMajor(payoutMinor, emitCurr, rates || {})
            const betUsd = Number(betConv?.usd)
            const winUsd = Number(winConv?.usd)
            emitCasinoBetAdded({
              slotSlug,
              slotName: matchedSlot?.name || slotSlug,
              currencyCode: emitCurr,
              betAmount: betValue,
              winAmount: payoutMinor,
              betUsd: Number.isFinite(betUsd) ? betUsd : null,
              winUsd: Number.isFinite(winUsd) ? winUsd : null,
              multiplier: betValue > 0 ? payoutMinor / betValue : 0,
              roundId: b?.iid || b?.id || null,
              addedAt: Date.now(),
            })
          }
        }
      } else {
        if (BONUS_HUNT_DEBUG && pending.length > 0) {
          console.log('[BH houseBet] NO MATCH → recent', {
            gameSlug,
            rawAmount,
            rawAmountUsd,
            amountAsMinor,
            curr,
            target,
            pending: pending.map((p) => ({ slot: p.slotSlug, eff: p.effectiveBet, effUsd: toUsdFromTarget(p.effectiveBet), base: p.baseBet })),
          })
        }
        recentHouseBetsRef.current = [
          { gameSlug, rawAmount, amountAsMinor, rawPayout, curr, ts: Date.now() },
          ...recentHouseBetsRef.current,
        ].slice(0, 30)
      }
    }).catch(() => null) // ohne Live-Abgleich zählen die Antworten der Slots

    setHuntState(() => {
      const next = {}
      toRun.forEach((s) => {
        next[s.slug] = { status: 'waiting', spins: 0, totalWagered: 0 }
      })
      return next
    })

    const useParallel = parallelHuntEnabled && maxParallelSlots >= 2 && toRun.length > 1
    const queue = useParallel ? [...toRun] : null

    // Stop beendet auch das Warten zwischen zwei Versuchen, danach wird nichts mehr gesetzt.
    const pause = async (ms) => {
      const until = Date.now() + ms
      while (!cancelRef.current && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
    }
    /** Cloudflare-Seiten mehrmals, andere Fehler einmal wiederholen. null = gestoppt. */
    async function withRetries(call) {
      let cloudflareTries = 0
      let otherTries = 0
      while (!cancelRef.current) {
        try {
          return await call()
        } catch (err) {
          const again = isCloudflareError(err) ? cloudflareTries++ < CLOUDFLARE_MAX_RETRIES : otherTries++ < 1
          if (!again) throw err
          await pause(isCloudflareError(err) ? CLOUDFLARE_RETRY_WAIT_MS : GENERIC_RETRY_WAIT_MS)
        }
      }
      return null
    }

    async function runSingleSlot(slot) {
      const provider = getProvider(slot.providerId)
      if (!provider?.startSession || !provider?.placeBet) {
        setHuntState((h) => ({
          ...h,
          [slot.slug]: { ...h[slot.slug], status: 'done', spins: 0, totalWagered: 0, error: getT()('Anbieter wird nicht unterstützt', 'Provider not supported') },
        }))
        return
      }

      setHuntState((h) => ({ ...h, [slot.slug]: { ...h[slot.slug], status: 'spinning' } }))

      const finish = (patch) => setHuntState((h) => ({ ...h, [slot.slug]: { ...h[slot.slug], status: 'done', ...patch } }))
      const newSession = () => withRetries(() => provider.startSession(accessToken, slot.slug, sessionSource, sessionTarget))

      let session
      try {
        session = await newSession()
      } catch (err) {
        setError(`${slot.name}: ${err?.message || getT()('Keine Verbindung zum Slot', 'Session failed')}`)
        finish({ error: err?.message || 'Session failed' })
        return
      }
      if (!session) return // gestoppt

      const picked = stakeForSlot(session.betLevels, huntStake)
      if (!picked.stake) {
        finish({ skipped: true, note: picked.tooHigh
          ? getT()(`Mindesteinsatz ${formatBetLabel(picked.tooHigh, sessionTarget)}`, `Minimum stake ${formatBetLabel(picked.tooHigh, sessionTarget)}`)
          : getT()('Keine Einsatzstufen bekannt, bitte einen Einsatz wählen', 'No stake levels known, please choose a stake') })
        return
      }
      const betAmount = picked.stake

      let slotSpins = 0
      let slotWagered = 0
      let slotWon = 0
      let gotBonus = false
      let noExtraBet = false
      let spinsSinceRefresh = 0
      let lastBalance = session?.initialBalance ?? null
      let genericSpinRetryUsed = false

      while (!cancelRef.current && !gotBonus) {
        if (maxLossMinor > 0 && slotWagered - slotWon >= maxLossMinor) {
          finish({ spins: slotSpins, totalWagered: slotWagered, stoppedLoss: true })
          break
        }
        if (maxSpinsPerSlot > 0 && slotSpins >= maxSpinsPerSlot) {
          setHuntState((h) => ({
            ...h,
            [slot.slug]: {
              status: 'done',
              spins: slotSpins,
              totalWagered: slotWagered,
              skipped: true,
            },
          }))
          break
        }

        try {
          if (sessionRefreshSpins > 0 && spinsSinceRefresh >= sessionRefreshSpins) {
            session = await newSession()
            if (!session) break
            spinsSinceRefresh = 0
          }

          const useExtraBet = extraBet && !noExtraBet && !isSlotNoExtraBet(slot.slug)
          const placeBetOpts = {
            slotSlug: slot.slug,
            skipContinueOnBonus: true,
            gambleOnBonus: gambleOption,
            ...(gambleOption && supportsFsGamble({ slug: slot.slug }) ? { fsGambleTarget } : {}),
            ...(minScatterForStop >= 1 ? { skipContinueIfBonusMinScatter: minScatterForStop } : {}),
          }
          let usedExtraBet = useExtraBet
          let result
          try {
            result = await withRetries(() => provider.placeBet(session, betAmount, useExtraBet, false, placeBetOpts))
          } catch (err) {
            if (!useExtraBet) throw err
            // Manche Slots lehnen den Extra-Einsatz ab: mit neuer Session ohne ihn weiterspielen.
            result = await withRetries(async () => {
              session = await provider.startSession(accessToken, slot.slug, sessionSource, sessionTarget)
              spinsSinceRefresh = 0
              if (session?.initialBalance != null) lastBalance = session.initialBalance
              return cancelRef.current ? null : provider.placeBet(session, betAmount, false, false, placeBetOpts)
            })
            usedExtraBet = false
            noExtraBet = true
          }
          if (!result) break // gestoppt
          const { data, nextSeq, session: updatedSession, initialBonusScatter } = result
          session = updatedSession || { ...session, seq: nextSeq }
          spinsSinceRefresh += 1

          const effectiveBet = getEffectiveBetAmount(betAmount, usedExtraBet, slot.slug, session)
          const parsed = parseBetResponse(data, effectiveBet)
          if (!parsed.success) throw new Error(parsed.error || getT()('Spin abgelehnt', 'Spin rejected'))
          // Stake Engine meldet jeden Bonus als „fs“ – getImpliedScatterLevel (Hacksaw) würde daraus immer 3 machen.
          const scatterForStat = initialBonusScatter ??
            (data?._stakeEngine ? parsed.scatterCount : null) ??
            getImpliedScatterLevel(parsed, slot.slug) ?? parsed.scatterCount
          slotSpins += 1
          slotWagered += effectiveBet

          if (BONUS_HUNT_DEBUG) {
            console.log('[BH spin] parsed', {
              slot: slot.slug,
              effectiveBet,
              parsedWin: parsed.winAmount,
              parsedBalance: parsed.balance,
              currencyCode: parsed.currencyCode,
              isBonus: parsed.isBonus,
              lastAwa: data?.round?.events?.length ? data.round.events[data.round.events.length - 1]?.awa : null,
            })
          }

          saveSlotSpinSample({ slotSlug: slot.slug, slotName: slot.name, providerId: slot.providerId, request: { betAmount, extraBet: usedExtraBet, ...placeBetOpts }, response: data, skipIfFull: true })
          if (parsed.isBonus) saveBonusSpinSample({ slotSlug: slot.slug, slotName: slot.name, providerId: slot.providerId, request: { betAmount, extraBet: usedExtraBet, ...placeBetOpts }, response: data })
          else saveUndetectedHighWinSample(parsed, { slotSlug: slot.slug, slotName: slot.name, providerId: slot.providerId, request: { betAmount, extraBet: usedExtraBet, ...placeBetOpts }, response: data })
          if (isSaveBonusLogsEnabled() && parsed.isBonus) {
            saveBonusLog({
              slotSlug: slot.slug,
              slotName: slot.name,
              betAmount,
              effectiveBet,
              request: { betAmount, extraBet: usedExtraBet },
              response: data,
              parsed: { isBonus: parsed.isBonus, scatterCount: parsed.scatterCount, bonusFeatureId: parsed.bonusFeatureId },
            })
          }

          let winAmount = parsed.winAmount
          const recentHb = recentHouseBetsRef.current
          const tol = (v) => Math.max(1, Math.abs(v) * 0.02)
          const hbIdx = recentHb.findIndex((hb) => {
          if (!slotMatchesGame(slot.slug, hb.gameSlug)) return false
            const amtMinor = hb.amountAsMinor ?? hb.rawAmount
            return (
              Math.abs(effectiveBet - hb.rawAmount) <= tol(hb.rawAmount) ||
              Math.abs(effectiveBet - amtMinor) <= tol(amtMinor) ||
              Math.abs(betAmount - hb.rawAmount) <= tol(hb.rawAmount) ||
              Math.abs(betAmount - amtMinor) <= tol(amtMinor)
            )
          })
          if (hbIdx >= 0) {
            const hb = recentHb[hbIdx]
            const stakeSendsMajor = (hb.rawAmount ?? 0) < 500
            winAmount = stakeSendsMajor ? toMinor(hb.rawPayout ?? 0, hb.curr || targetCurrency) : (hb.rawPayout ?? hb.payout ?? 0)
            if (BONUS_HUNT_DEBUG) console.log('[BH spin] recentHb match → win', { parsedWin: parsed.winAmount, winFromHb: winAmount, hb: { rawPayout: hb.rawPayout, curr: hb.curr, stakeSendsMajor } })
            recentHouseBetsRef.current = recentHb.filter((_, i) => i !== hbIdx)
          }
          slotWon += winAmount || 0
          if (parsed.balance != null) lastBalance = parsed.balance

          if (parsed.balance != null) {
            if (BONUS_HUNT_DEBUG) {
              const curr = parsed.currencyCode || targetCurrency
              const u = toUnits(parsed.balance, curr)
              const rate = isUsdLikeCurrency((curr || '').toLowerCase()) ? 1 : Number(rates[(curr || '').toLowerCase()] || 0)
              const usd = rate > 0 ? u * rate : null
              console.log('[BH balance]', { raw: parsed.balance, curr, units: u, usdEst: usd != null ? usd.toFixed(2) : 'n/a(no-rate)' })
            }
            setCurrentBalance(parsed.balance)
            setCurrencyCode(parsed.currencyCode)
          }

          let shouldStopOnBonus = false
          if (provider.shouldSkipBonus) {
            shouldStopOnBonus = provider.shouldSkipBonus(parsed, {
              slotSlug: slot.slug,
              skipContinueOnBonus: true,
              skipContinueIfBonusMinScatter: minScatterForStop
            })
          } else {
            const bonusMeetsScatter = minScatterForStop <= 0 ||
              (parsed.scatterCount != null && parsed.scatterCount >= minScatterForStop) ||
              (parsed.scatterCount == null && parsed.isBonus)
            shouldStopOnBonus = (parsed.shouldStopOnBonus ?? parsed.isBonus) && bonusMeetsScatter
          }

          if (isFsGambleWon(data)) shouldStopOnBonus = true

          // StakeEngine/RGS Sonderfall (Wizard 2000 u. a.): Trigger + Ende des Bonus liegen bereits
          // in derselben Play-Response (freeSpinTrigger + freeSpinEnd). Dann ist der Bonus serverseitig
          // schon ausgespielt und kann nicht mehr "ungeoeffnet" gejagt werden.
          const stateItems = data?._stakeEngine?.raw?.round?.state
          if (shouldStopOnBonus && Array.isArray(stateItems) && stateItems.length > 0) {
            const stateTypes = new Set(
              stateItems
                .map((s) => String(s?.type || '').toLowerCase().replace(/[_-]/g, ''))
                .filter(Boolean)
            )
            // Pop Up Atlas: trigger … chapterEnd = Kapitel komplett im selben Book ausgespielt.
            const autoResolvedInSameSpin =
              (stateTypes.has('freespintrigger') && stateTypes.has('freespinend')) ||
              (stateTypes.has('trigger') && stateTypes.has('chapterend'))
            if (autoResolvedInSameSpin) {
              shouldStopOnBonus = false
            }
          }

          const hitMulti = stopOnMulti && winAmount > 0 && effectiveBet > 0 && winAmount / effectiveBet >= stopOnMultiplier

          // Bei Stopp auf Bonus: Win nicht in Statistik – der Bonus wird vom User selbst gespielt
          const statWinAmount = shouldStopOnBonus ? 0 : winAmount

          const historyId = `${slot.slug}-${Date.now()}-${slotSpins}`
          pendingSpinsRef.current = [
            ...pendingSpinsRef.current,
            { slotSlug: slot.slug, effectiveBet, baseBet: betAmount, historyId, stoppedBonus: shouldStopOnBonus },
          ]
          const huntCurr = String(parsed.currencyCode || targetCurrency || 'usd').toLowerCase()
          const huntBetConv = convertMinorToUsdMajor(effectiveBet, huntCurr, rates || {})
          const huntWinConv = convertMinorToUsdMajor(winAmount, huntCurr, rates || {})
          const huntBetUsd = Number(huntBetConv?.usd)
          const huntWinUsd = Number(huntWinConv?.usd)
          emitCasinoBetAdded({
            slotSlug: slot.slug,
            slotName: slot.name,
            currencyCode: huntCurr,
            betAmount: effectiveBet,
            winAmount,
            betUsd: Number.isFinite(huntBetUsd) ? huntBetUsd : null,
            winUsd: Number.isFinite(huntWinUsd) ? huntWinUsd : null,
            multiplier: effectiveBet > 0 ? winAmount / effectiveBet : 0,
            roundId: parsed.roundId ?? parsed.betId ?? null,
            addedAt: Date.now(),
          })
          setBetHistory((h) => [
            ...h,
            {
              id: historyId,
              slotSlug: slot.slug,
              slotName: slot.name,
              currencyCode: huntCurr,
              betAmount: effectiveBet,
              winAmount: statWinAmount,
              isBonus: parsed.isBonus || (scatterForStat != null && scatterForStat >= 3),
              scatterCount: scatterForStat,
              balance: parsed.balance,
              stoppedBonus: shouldStopOnBonus,
              betUsdSnapshotMajor: (() => {
                const curr = String(parsed.currencyCode || targetCurrency || 'usd').toLowerCase()
                const conv = convertMinorToUsdMajor(effectiveBet, curr, rates || {})
                const usd = Number(conv?.usd)
                return Number.isFinite(usd) ? usd : undefined
              })(),
              winUsdSnapshotMajor: (() => {
                const curr = String(parsed.currencyCode || targetCurrency || 'usd').toLowerCase()
                const conv = convertMinorToUsdMajor(statWinAmount, curr, rates || {})
                const usd = Number(conv?.usd)
                return Number.isFinite(usd) ? usd : undefined
              })(),
              fxRateSnapshot: (() => {
                const curr = String(parsed.currencyCode || targetCurrency || 'usd').toLowerCase()
                const conv = convertMinorToUsdMajor(effectiveBet, curr, rates || {})
                const r = Number(conv?.fxRate)
                return Number.isFinite(r) ? r : undefined
              })(),
            },
          ])

          if (lastBalance != null && (lastBalance <= 0 || lastBalance < effectiveBet)) {
            finish({ spins: slotSpins, totalWagered: slotWagered, balanceEmpty: true })
            setError(lastBalance <= 0
              ? getT()('Guthaben leer, die Jagd ist gestoppt.', 'Balance empty, the hunt has stopped.')
              : getT()('Das Guthaben reicht nicht für den nächsten Einsatz.', 'Balance too low for the next bet.'))
            cancelRef.current = true
            return
          }

          if (shouldStopOnBonus || hitMulti) {
            gotBonus = true
            notifyBonusHit(slot.name, slotSpins)
            setHuntState((h) => ({
              ...h,
              [slot.slug]: {
                status: 'done',
                spins: slotSpins,
                totalWagered: slotWagered,
                bonusWin: shouldStopOnBonus ? winAmount : undefined,
                multiWin: hitMulti ? winAmount : undefined,
                scatterCount: scatterForStat ?? parsed.scatterCount,
              },
            }))
          } else {
            setHuntState((h) => ({
              ...h,
              [slot.slug]: { ...h[slot.slug], spins: slotSpins, totalWagered: slotWagered },
            }))
          }
          genericSpinRetryUsed = false
        } catch (err) {
          if (!isCloudflareError(err) && !genericSpinRetryUsed) {
            genericSpinRetryUsed = true
            await pause(GENERIC_RETRY_WAIT_MS)
            // Eine abgelaufene Verbindung würde den nächsten Versuch gleich wieder scheitern lassen.
            session = (await newSession().catch(() => null)) ?? session
            continue
          }
          setError(`${slot.name}: ${err?.message || getT()('Spin fehlgeschlagen', 'Spin failed')}`)
          finish({ error: err?.message || 'Spin failed' })
          break
        }

        await new Promise((r) => setTimeout(r, 50))
      }
    }

    try {
      if (useParallel) {
        const runWorker = async () => {
          while (queue.length > 0 && !cancelRef.current) {
            const slot = queue.shift()
            if (!slot) break
            await runSingleSlot(slot)
          }
        }
        const workerCount = Math.min(maxParallelSlots, toRun.length)
        await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
      } else {
        for (const slot of toRun) {
          if (cancelRef.current) break
          await runSingleSlot(slot)
        }
      }
    } finally {
      // Nach Stop bleiben die übrigen Slots offen und lassen sich fortsetzen.
      setHuntState((h) => Object.fromEntries(Object.entries(h).map(([slug, state]) => [slug, state.status === 'done' ? state : { ...state, status: 'stopped' }])))
      setIsRunning(false)
    }
    emitHuntRuntimeEvent('hunt.complete', {
      cancelled: !!cancelRef.current,
      slotsProcessed: toRun.length,
    })
  }

  useEffect(() => {
    return () => {
      try {
        if (houseBetSubRef.current?.disconnect) houseBetSubRef.current.disconnect()
      } catch (_) {}
      houseBetSubRef.current = null
      try {
        if (loggerBetSubRef.current?.disconnect) loggerBetSubRef.current.disconnect()
      } catch (_) {}
      loggerBetSubRef.current = null
      bonusResolveTimersRef.current.forEach((t) => clearTimeout(t))
      bonusResolveTimersRef.current.clear()
    }
  }, [])

  function stopHunt() {
    cancelRef.current = true
    emitHuntRuntimeEvent('hunt.stop', { reason: 'manual-stop' })
  }

  const statsCurrency = String(currencyCode || sessionTarget || 'usdc').toLowerCase()
  const toUsd = (minor, code = statsCurrency) => Number(convertMinorToUsdMajor(Number(minor) || 0, code, currencyRates).usd) || 0

  // Verlauf und Summen einmal pro Sekunde, nicht bei jedem Spin.
  const sampledBets = useSampled(betHistory, 1000)
  const run = useMemo(() => {
    let net = 0
    let wagered = 0
    for (const bet of sampledBets) {
      const { betUsd, winUsd } = entryUsdMajors(bet, currencyRates)
      net += winUsd - betUsd
      wagered += betUsd
    }
    return sampledBets.length ? { net, wagered } : null
  }, [sampledBets, currencyRates])
  useRunControl('bonus-hunt', stopHunt, run?.net, () => {
    cancelRef.current = true
  }, run?.wagered ?? null)

  const huntSlugs = Object.keys(huntState)
  const huntOver = !isRunning && huntSlugs.length > 0
  const remainingSlugs = huntOver ? openHuntSlugs(huntState).filter((slug) => !hasBonusSlugs.has(slug)) : []
  const resultRows = huntSlugs.map((slug) => ({ slug, name: slotNameBySlug.get(slug) || slug, state: huntState[slug] }))

  // Zum Öffnen: in dieser Jagd gefundene Boni und von Hand markierte Slots.
  const openable = useMemo(() => {
    const slugs = new Set(Object.keys(huntState).filter((slug) => hasFoundBonus(huntState[slug])))
    for (const slug of selectedSlugs) if (hasBonusSlugs.has(slug)) slugs.add(slug)
    return [...slugs].map((slug) => slots.find((slot) => slot.slug === slug)).filter(Boolean)
  }, [huntState, selectedSlugs, hasBonusSlugs, slots])

  const openings = Object.values(bonusOpeningResults)
  const resolvedOpenings = openings.filter((entry) => entry?.status === 'resolved' && Number(entry?.payoutMinor) > 0)
  const pendingOpenings = openings.filter((entry) => entry?.status === 'opened' || entry?.status === 'closed_pending')
  const openingWonUsd = resolvedOpenings.reduce((sum, entry) => sum + toUsd(entry.payoutMinor), 0)
  const openingLeft = Math.max(0, openable.length - resolvedOpenings.length)
  // Was die Jagd gekostet hat: Differenz des Guthabens vom Start bis zum ersten geöffneten Bonus.
  const huntCostUsd = useMemo(() => {
    const first = betHistory.find((bet) => bet?.balance != null)
    const start = huntStartBalanceMinorSnapshot ?? (first
      ? Number(first.balance) + (Number(first.betAmount) || 0) - (first.stoppedBonus ? 0 : Number(first.winAmount) || 0)
      : null)
    const end = firstOpeningBalanceMinor ?? currentBalance
    if (start == null || end == null) return 0
    return Math.max(0, Number(convertMinorToUsdMajor(start - end, statsCurrency, currencyRates).usd) || 0)
  }, [betHistory, huntStartBalanceMinorSnapshot, firstOpeningBalanceMinor, currentBalance, statsCurrency, currencyRates])
  const openingNetUsd = openingWonUsd - huntCostUsd
  const stakeUsd = useMemo(() => {
    const bets = betHistory.filter((bet) => Number(bet?.betAmount) > 0)
    return bets.length ? bets.reduce((sum, bet) => sum + entryUsdMajors(bet, currencyRates).betUsd, 0) / bets.length : 0
  }, [betHistory, currencyRates])
  const neededUsd = openingLeft > 0 ? Math.max(0, -openingNetUsd) / openingLeft : 0

  const currencyGroups = {
    source: preferredSite === 'eu'
      ? [{ label: t('Konto', 'Account'), options: goldOpts }]
      : [{ label: t('Krypto', 'Crypto'), options: sourceCryptoOpts }, { label: 'Fiat', options: sourceFiatOpts }],
    target: [{ label: 'Fiat', options: targetFiatOpts }, { label: t('Krypto', 'Crypto'), options: targetCryptoOpts }],
  }
  const toHunt = selectedSlots.filter((slot) => !hasBonusSlugs.has(slot.slug)).length
  const moreRules = [maxSpinsPerSlot > 0, stopOnMulti, minScatterForStop > 0, sessionRefreshSpins > 0, gambleOption, parallelHuntEnabled].filter(Boolean).length

  return (
    <div className="kit kit-split bonushunt-root">
      <div className="kit-main">
        {huntSlugs.length > 0 && (
          <HuntResults
            rows={resultRows}
            running={isRunning}
            bets={sampledBets}
            rates={currencyRates}
            balance={currentBalance == null ? null : formatUsd(toUsd(currentBalance))}
            missingRate={hasStakeRate(statsCurrency, currencyRates) ? null : t(
              `Kein Wechselkurs für ${statsCurrency.toUpperCase()}, die Dollar-Beträge fehlen deshalb.`,
              `No exchange rate for ${statsCurrency.toUpperCase()}, so dollar amounts are missing.`
            )}
            hasBonus={hasBonusSlugs}
            opened={wheelOpenedSlugs}
            openings={bonusOpeningResults}
            toUsd={toUsd}
            onToggleHasBonus={handleToggleHasBonus}
          />
        )}

        {!isRunning && openable.length > 0 && (
          <section className="kit-panel" aria-label={t('Boni öffnen', 'Open bonuses')}>
            <div className="kit-head">
              <h2>{t('Boni öffnen', 'Open bonuses')}<small>{t(`${wheelOpenedSlugs.size} von ${openable.length} gezogen`, `${wheelOpenedSlugs.size} of ${openable.length} drawn`)}</small></h2>
              <button type="button" className="pult-btn is-quiet" onClick={() => void navigator.clipboard?.writeText(openable.map((slot) => slot.name || slot.slug).join('\n'))} title={t('Ein Name je Zeile, passend für WheelOfNames.com', 'One name per line, fits WheelOfNames.com')}>{t('Namen kopieren', 'Copy names')}</button>
              <button type="button" className="pult-btn" disabled={!lastWheelWinner?.slug} onClick={() => void openBonusGamePopup(lastWheelWinner, 'manual')}>{lastWheelWinner?.name ? t(`${lastWheelWinner.name} öffnen`, `Open ${lastWheelWinner.name}`) : t('Spiel öffnen', 'Open game')}</button>
            </div>
            <SlotSlider
              slots={openable}
              openedSlugs={wheelOpenedSlugs}
              onWinner={(slot) => {
                if (!slot?.slug) return
                setLastWheelWinner(slot)
                setWheelOpenedSlugs((prev) => new Set([...prev, slot.slug]))
                if (autoOpenGame) void openBonusGamePopup(slot, 'auto')
              }}
            />
            <Check of={[autoOpenGame, setAutoOpenGame]} label={t('Gezogenen Slot gleich öffnen', 'Open the drawn slot right away')} />
            {openings.length > 0 && (
              <dl className="kit-facts">
                <Fact label={t('Gewonnen', 'Won')}>{formatUsd(openingWonUsd)}</Fact>
                <Fact label={t('Kosten der Jagd', 'Cost of the hunt')}>{formatUsd(huntCostUsd)}</Fact>
                <Fact label={t('Ergebnis', 'Result')} tone={netTone(openingNetUsd)}>{formatNet(openingNetUsd)}</Fact>
                <Fact label={t('Nötig je Bonus', 'Needed per bonus')}>{neededUsd > 0 ? `${formatUsd(neededUsd)}${stakeUsd > 0 ? `, ${formatMulti(neededUsd / stakeUsd)}` : ''}` : t('erreicht', 'reached')}</Fact>
              </dl>
            )}
            {pendingOpenings.length > 0 && <p className="kit-note">{t('Auszahlung noch offen:', 'Payout pending:')} {pendingOpenings.map((entry) => entry.slotName || entry.slotSlug).join(', ')}</p>}
          </section>
        )}

        <HuntSlotPicker
          slots={slots}
          selected={selectedSlugs}
          onChange={setSelectedSlugs}
          favorites={favorites}
          hasBonus={hasBonusSlugs}
          onToggleHasBonus={handleToggleHasBonus}
          onClearHasBonus={handleUncheckAllBonus}
          onSlotSetsChanged={onSlotSetsChanged}
          disabled={isRunning}
        />
      </div>

      <aside className="kit-panel kit-side pult-settings" aria-label={t('Einstellungen der Jagd', 'Hunt settings')}>
        <div className="kit-go">
          {isRunning
            ? <button type="button" className="pult-btn is-hot" onClick={stopHunt}>{t('Jagd stoppen', 'Stop hunt')}</button>
            : <button type="button" className="pult-btn is-primary" onClick={() => runHunt()} disabled={toHunt === 0}>{toHunt === 1 ? t('Jagd auf 1 Slot starten', 'Hunt 1 slot') : t(`Jagd auf ${toHunt} Slots starten`, `Hunt ${toHunt} slots`)}</button>}
        </div>
        {remainingSlugs.length > 0 && remainingSlugs.length !== toHunt && <button type="button" className="pult-btn" onClick={() => runHunt(remainingSlugs)}>{t(`Nur die ${remainingSlugs.length} ohne Bonus weiterspielen`, `Continue the ${remainingSlugs.length} without a bonus`)}</button>}
        {error && <p className="kit-alert" role="alert">{error}</p>}
        {toHunt === 0 && !isRunning && <p>{selectedSlugs.length ? t('Alle gewählten Slots sind mit „hat Bonus“ markiert und werden übersprungen.', 'All selected slots are marked “has bonus” and will be skipped.') : t('Wähl links die Slots aus, die gespielt werden sollen.', 'Choose the slots to play on the left.')}</p>}

        <section>
          <h3>{t('Einsatz', 'Stake')}</h3>
          <div className="pult-set-pair">
            <CurrencyPick
              of={[sourceCurrency, (code) => { setSourceCurrency(code); if (preferredSite === 'eu') setTargetCurrency(code) }]}
              groups={currencyGroups.source}
              label={t('Konto', 'Account')}
              disabled={isRunning}
            />
            {preferredSite !== 'eu' && <CurrencyPick of={[targetCurrency, setTargetCurrency]} groups={currencyGroups.target} label={t('Im Spiel', 'In game')} disabled={isRunning} />}
          </div>
          <label className="pult-set-field">
            <span>{t('Höchstens pro Spin', 'At most per spin')}</span>
            <select value={wantedStake ?? ''} disabled={isRunning} onChange={(event) => setStake(event.target.value ? { minor: Number(event.target.value), currency: sessionTarget } : null)}>
              <option value="">{t('Kleinster Einsatz jedes Slots', 'Lowest stake of each slot')}</option>
              {stakeOptions.map((value) => <option key={value} value={value}>{formatBetLabel(value, sessionTarget)}</option>)}
            </select>
          </label>
          <p>{t('Kennt ein Slot die Stufe nicht, nimmt er die nächstkleinere. Ist sein Mindesteinsatz höher, wird er übersprungen.', 'If a slot lacks this level it uses the next lower one. If its minimum is higher, it is skipped.')}</p>
          <Check of={[extraBet, setExtraBet]} label={t('Extra-Einsatz', 'Extra bet')} disabled={isRunning} title={t('Kostet je nach Slot das 1,5- bis 15-Fache des Einsatzes. Slots ohne dieses Angebot spielen normal.', 'Costs 1.5 to 15 times the stake, depending on the slot. Slots without it play normally.')} />
          <Row label={t('Verlustgrenze je Slot', 'Loss limit per slot')} unit="$"><Num of={[maxLossUsd, setMaxLossUsd]} decimals placeholder={t('aus', 'off')} label={t('Verlustgrenze je Slot in Dollar', 'Loss limit per slot in dollars')} disabled={isRunning} /></Row>
        </section>

        <details>
          <summary>{t('Weitere Regeln', 'More rules')}{moreRules > 0 && <span>{t(`${moreRules} aktiv`, `${moreRules} active`)}</span>}</summary>
          <Row label={t('Höchstens je Slot', 'At most per slot')} unit="Spins"><Num of={[maxSpinsPerSlot, setMaxSpinsPerSlot]} placeholder="∞" label={t('Höchste Zahl Spins je Slot', 'Maximum spins per slot')} disabled={isRunning} /></Row>
          <Row label={t('Bonus zählt', 'Bonus counts')}>
            <select aria-label={t('Ab wie vielen Scattern der Bonus zählt', 'From how many scatters the bonus counts')} value={minScatterForStop} disabled={isRunning} onChange={(event) => setMinScatterForStop(Number(event.target.value))}>
              <option value={0}>{t('jeder', 'any')}</option>
              <option value={3}>{t('ab 3 Scatter', '3+ scatters')}</option>
              <option value={4}>{t('ab 4 Scatter', '4+ scatters')}</option>
              <option value={5}>{t('ab 5 Scatter', '5 scatters')}</option>
            </select>
          </Row>
          <Check of={[stopOnMulti, setStopOnMulti]} label={t('Auch fertig ab', 'Also done from')} disabled={isRunning}><Num of={[stopOnMultiplier, setStopOnMultiplier]} min={2} label={t('Multiplikator', 'Multiplier')} disabled={isRunning || !stopOnMulti} /><small>×</small></Check>
          <Check of={[parallelHuntEnabled, setParallelHuntEnabled]} label={t('Gleichzeitig spielen', 'Play at the same time')} disabled={isRunning}><Num of={[maxParallelSlots, setMaxParallelSlots]} min={2} max={12} label={t('Slots gleichzeitig', 'Slots at the same time')} disabled={isRunning || !parallelHuntEnabled} /><small>Slots</small></Check>
          <Check of={[gambleOption, setGambleOption]} label={t('Bonus riskieren (Gamble)', 'Gamble the bonus')} disabled={isRunning} title={t('Nur bei Slots, die ein Risiko-Spiel vor dem Bonus anbieten', 'Only for slots that offer a gamble before the bonus')} />
          {gambleOption && selectedSlots.some((slot) => supportsFsGamble({ slug: slot.slug })) && (
            <Row label={t('Freispiele hochspielen bis', 'Gamble free spins up to')} title={t('Ein verlorener Versuch kostet den ganzen Bonus, die Jagd geht weiter. Etwa 1 von 5 kommt von 10 auf 30 (Power of Merlin), 1 von 3 von 10 auf 22 (Power of Thor).', 'A lost gamble costs the whole bonus, the hunt continues. About 1 in 5 makes it from 10 to 30 (Power of Merlin), 1 in 3 from 10 to 22 (Power of Thor).')}>
              <select aria-label={t('Freispiele hochspielen bis', 'Gamble free spins up to')} value={fsGambleTarget} disabled={isRunning} onChange={(event) => setFsGambleTarget(Number(event.target.value))}>
                {FS_GAMBLE_TARGETS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Row>
          )}
          <Row label={t('Neu verbinden nach', 'Reconnect after')} unit="Spins"><Num of={[sessionRefreshSpins, setSessionRefreshSpins]} placeholder={t('nie', 'never')} label={t('Neu verbinden nach Spins', 'Reconnect after spins')} disabled={isRunning} /></Row>
        </details>

        <details>
          <summary>{t('Protokoll', 'Log')}</summary>
          <Check of={[saveBonusLogs, handleToggleBonusLogs]} label={t('Gefundene Boni mitschreiben', 'Record found bonuses')} disabled={isRunning} />
          <div className="pult-set-actions">
            <button type="button" className="pult-btn" onClick={() => exportBonusLogsAsFile()} disabled={isRunning}>{t('Als Datei speichern', 'Save as file')}</button>
            <button type="button" className="pult-btn is-quiet" onClick={() => { if (window.confirm(t('Protokoll der Boni löschen?', 'Delete the bonus log?'))) clearBonusLogs() }} disabled={isRunning}>{t('Löschen', 'Delete')}</button>
          </div>
        </details>
      </aside>
    </div>
  )
}
