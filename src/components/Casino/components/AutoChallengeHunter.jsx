import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { HUNTER_MAX_SPIN_ERRORS, hunterErrorRetryMs } from '../utils/telegramHunterRun'
import { useRunControl } from '../../../engine/runControls'
import {
  fetchClaimedChallengesFirstPage,
  fetchChallengeListMerged,
  fetchCurrencyRates,
  extractProviderGroupSlug,
} from '../api/stakeChallenges'
import { getProvider } from '../api/providers'
import { isFiat, isStable, formatAmount, formatChallengeAmountWithSymbol, toUnits, toMinor, ZERO_DECIMAL_CURRENCIES } from '../utils/formatAmount'
import { isGoldCoinCurrency } from '../utils/currencyMeta'
import { parseBetResponse } from '../utils/parseBetResponse'
import { CURRENCY_GROUPS, EU_CURRENCIES, PROVIDER_CURRENCIES, isEuGoldCoinCode } from '../constants/currencies'
import { useStakeSiteStore } from '../../../store/stakeSiteStore'
import { notifyChallengeStart, requestNotificationPermission } from '../utils/notifications'
import { addDiscoveredFromChallenges, inferProviderId } from '../utils/discoveredSlots'
import {
  effectiveSpinMultiplierFromParsed,
  resolveStakeEnginePayoutMultiplier,
  skipStakeEngineEndRoundAfterSuccessfulPlay,
} from '../api/providers/stakeEngine'
import { ProfitCircularBuffer } from '../utils/profitCircularBuffer'
import {
  queueHunterBetHistory,
  flushHunterBetHistory,
  clearHunterBetHistoryBuffer,
} from '../utils/hunterBetHistoryBuffer'
import {
  formatStakeShareBetId,
  isPersistableStakeHouseBetShareId,
  pickNumericCasinoBetId,
  isStakeRgsInternalBetId,
} from '../utils/stakeBetShareId'
import { normalizeBetSlugForHouseMatch } from '../utils/slotSlugMatching'
import { isStakeEngineProviderId } from '../utils/stakeRgsSlug'
import {
  normalizeHunterMultiByProvider,
  trimPendingQueues,
  flushHouseBetRetryBufferForSlug,
} from '../utils/hunterPendingHouseBetMatch'
import { setHunterSlotTargets } from '../utils/hunterSlotTargetsBridge'
import { attachHunterHouseBetCoordinator } from '../utils/hunterHouseBetCoordinator'
import { isChallengeHubResourceMode, setChallengeHubResourceMode } from '../utils/challengeHubResourceMode'
import { betShareIdRegistry } from '../utils/betShareIdRegistry'
import { saveFirstSlotWinIfNeeded } from '../utils/slotFirstWin'
import { getHunterState, saveHunterState, clearHunterState, syncFromApiChallenges, markChallengeCompleted } from '../utils/challengeCompletion'
import { getChallengeHubRecentBets, publishChallengeHubBet } from '../utils/challengeHubLiveFeed'
import { spinExportRows } from '../utils/hubSessionExport'
import {
  clearPendingHouseBetsForRun,
} from '../utils/challengeHubBetIdPatch'
import { buildUsdSpinDelta } from '../utils/casinoStatsEngine'
import { buildStakeCasinoFairnessReferer, rotateStakeRgsGameSeed } from '../api/stakeFairness'
import { waitCasinoAccountPace } from '../utils/casinoAccountPace'
import { getT, useT } from '../../../i18n/useT'
import { Chart, Fact } from '../../Pult/kit'
import { formatClock, formatCount, formatNet, formatTarget, formatTimes, formatUsd, netTone } from '../../Pult/pultFormat'
import { receiveHunts } from '../utils/hunterInbox'
import { pickForQueue, reachedLimit } from '../utils/hunterRules'
import { LiveHouseBetsPanel } from './challengeHub/LiveHouseBetsPanel'
import { FoundChallenges } from './hunter/FoundChallenges'
import { HunterFeed } from './hunter/HunterFeed'
import { HunterQueue } from './hunter/HunterQueue'
import { HunterRuns } from './hunter/HunterRuns'
import { HunterSettings } from './hunter/HunterSettings'
import {
  assessChallengeDifficulty,
  clearDifficultyCache,
} from '../utils/challengeDifficulty'
import { isCruncherRateOrOverloadError } from '../api/stakeCruncherRequestQueue'

/** Challenge-Liste: alle Einträge wie von Stake; Provider aus Slug/WebSlots (`inferProviderId`), nicht blind stakeEngine. */

function resolveHunterProviderId(slug, challengeGame) {
  const fromChallenge = String(challengeGame?.providerId || '').toLowerCase()
  if (fromChallenge && fromChallenge !== 'stakeengine') return fromChallenge
  return inferProviderId(String(slug || ''))
}

const REFRESH_INTERVAL_MS = 2 * 60 * 1000 // 2 Minuten
/** Laufende Runs: erste Claimed-Seite prüfen (Stake all-claimed), auch ohne Scan/Autorun. */
const CLAIMED_POLL_INTERVAL_MS = 15 * 1000
/** DevTools: [Hunter-BetID] — nur bei Bedarf auf true (sonst volle Konsole). */
const DEBUG_HUNTER_BETID_MATCH = false
/** Chrome/F12-Konsole: Best-Multi + Bet-ID als `console.table` bei Änderung (zum Prüfen von Share-IDs). */
/** Wenn houseBets nie matcht: Best-Multi-UI trotzdem aus HTTP (sonst hängt die Anzeige). */
const HOUSEBET_DEFERRED_UI_MULTI_MS = 5000
/** Dedup-Set pro Run: ohne Obergrenze wächst der Speicher bei 200k+ Spins linear → UI/GC-Probleme. */
const HUNTER_SEEN_ROUND_DEDUP_MAX = 8000
const PROFIT_CHART_CAPACITY = 1000
const HUNTER_ACTIVE_RUNS_UI_FLUSH_MS = 400
const HUNTER_ACTIVE_RUNS_UI_FLUSH_MS_RESOURCE = 2000
/** UI-Obergrenze parallele Hunter-Läufe. */
const CHALLENGE_PARALLEL_SLIDER_MAX = 100

const HUNTER_TARGET_CANDIDATES = [
  ...CURRENCY_GROUPS.fiat.map((c) => c.value),
  ...CURRENCY_GROUPS.crypto.map((c) => c.value),
]

function generateHunterRunId() {
  return `h_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

/** Queue-Eintrag: eindeutiger Run + Challenge-ID + Index für die N-te Zielwährung (0 = günstigster Auto-Probe wie bisher). optional forcedTargetCurrency = manuelle Zielwährung (überschreibt Auto). */
function normalizeQueueItem(raw) {
  if (raw && typeof raw === 'object' && raw.runId && raw.challengeId) {
    const idx = Number(raw.currencySlotIndex)
    const f = raw.forcedTargetCurrency
    const src = raw.sourceCurrency
    const slug = raw.slotSlug
    const seedRaw = Number(raw.stakeRgsSeedResetEvery)
    const stakeRgsSeedResetEvery =
      Number.isFinite(seedRaw) && seedRaw >= 0
        ? Math.min(100000, Math.floor(seedRaw))
        : 0
    return {
      runId: String(raw.runId),
      challengeId: String(raw.challengeId),
      currencySlotIndex: Number.isFinite(idx) && idx >= 0 ? Math.floor(idx) : 0,
      forcedTargetCurrency:
        f != null && String(f).trim() !== '' ? String(f).trim().toLowerCase() : null,
      sourceCurrency:
        src != null && String(src).trim() !== '' ? String(src).trim().toLowerCase() : null,
      slotSlug: slug != null && String(slug).trim() !== '' ? String(slug).trim().toLowerCase() : null,
      stakeRgsSeedResetEvery,
    }
  }
  const cid = typeof raw === 'string' ? raw : raw?.challengeId
  return {
    runId: generateHunterRunId(),
    challengeId: String(cid),
    currencySlotIndex: 0,
    forcedTargetCurrency: null,
    sourceCurrency: null,
    slotSlug: null,
    stakeRgsSeedResetEvery: 0,
  }
}

function buildProbeCacheKey(providerId, slotSlug, sourceCurr, minBetUsd) {
  const pid = String(providerId || 'stakeengine').toLowerCase()
  const slug = String(slotSlug || '').toLowerCase()
  const src = String(sourceCurr || '').toLowerCase()
  const min = Number(minBetUsd || 0)
  return `${pid}|${slug}|${src}|${Number.isFinite(min) ? min.toFixed(6) : '0.000000'}`
}

function getRateForCurrency(rates, tCurr) {
  const c = (tCurr || '').toLowerCase()
  if (c === 'usd' || c === 'usdc' || c === 'usdt') return 1
  // Stake.eu GoldCoins: SC ≈ $1 display; GC treated as 1:1 for stake sizing
  if (c === 'sweeps' || c === 'gold' || c === 'xsc' || c === 'xgc' || c === 'xswp' || c === 'sc' || c === 'gc') return rates[c] || 1
  return rates[c] || 0
}

/**
 * Netto-Statistik pro Spin in USD (gleiche Spur wie challengeHub Bet-Liste).
 * houseBets bleibt für Share-IDs / Anreicherung; fehlende Wins werden aus dem Multi rekonstruiert
 * (sonst: Max/Highlights 5821x, Net ohne den Win).
 */
function hunterSpinKpiUsdDeltas(betMinor, winMinor, tCurr, rates) {
  return buildUsdSpinDelta(betMinor, winMinor ?? 0, tCurr || 'usd', rates || {})
}

/**
 * Win für Session-KPI / Run-Net.
 * - placeBet-Win > 0 immer bevorzugen (nie mit Display-Multi überschreiben).
 * - Nur wenn win=0 und ein echter Cashout-Multi (≥1.01×) bekannt ist → Multi×Einsatz.
 *   houseBets darf danach nur noch die fehlende Delta nachziehen, nicht doppelt buchen.
 */
function resolveHunterWinForStats(betMinor, winMinor, multi) {
  const bet = Number(betMinor) || 0
  const win = Number(winMinor) || 0
  if (win > 0) return win
  const m = Number(multi) || 0
  if (bet <= 0 || m < 1.01) return Math.max(0, win)
  const implied = Math.round(bet * m)
  return implied > 0 ? implied : 0
}

function effectiveUsdAfterRounding(minBetUsd, rate, tCurr) {
  const c = (tCurr || '').toLowerCase()
  if (!rate || rate <= 0) return null
  let targetBetUnits = minBetUsd / rate
  if (ZERO_DECIMAL_CURRENCIES.includes(c)) {
    targetBetUnits = Math.ceil(targetBetUnits)
  } else if (isFiat(c) || isGoldCoinCurrency(c)) {
    targetBetUnits = Math.ceil(targetBetUnits * 100) / 100
  } else {
    targetBetUnits = Math.ceil(targetBetUnits * 1e8) / 1e8
  }
  const minor = toMinor(targetBetUnits, c)
  return toUnits(minor, c) * rate
}

/**
 * Bei fast gleichem effektivem USD: Reihenfolge für Probes (niedrig = früher).
 * PKR/INR/… vor ARS/CLP/… — sonst schlägt oft Alphabet (ars vor pkr) bzw. zu wenige Proben.
 */
const FIAT_PROBE_PRIORITY = new Map([
  ['pkr', 0],
  ['inr', 1],
  ['idr', 2],
  ['php', 3],
  ['vnd', 4],
  ['krw', 5],
  ['jpy', 6],
  ['cny', 7],
  ['rub', 8],
  ['try', 9],
  ['pln', 10],
  ['ngn', 11],
  ['eur', 20],
  ['usd', 21],
  ['cad', 22],
  ['aud', 23],
  ['dkk', 24],
  ['ars', 50],
  ['mxn', 51],
  ['clp', 52],
  ['pen', 53],
  ['brl', 54],
  ['cop', 55],
])

function fiatProbeRank(tCurr) {
  const k = String(tCurr || '').toLowerCase()
  return FIAT_PROBE_PRIORITY.has(k) ? FIAT_PROBE_PRIORITY.get(k) : 100
}

const USD_EFF_TIE_EPS = 0.015

/**
 * PKR vs INR: `effectiveUsdAfterRounding` ignoriert echte Session-Bet-Levels (z. B. 10 PKR günstiger
 * als kleinstes INR). Wenn die Modell-USD fast gleich sind, PKR vor INR sortieren.
 */
const PKR_INR_MODEL_TIE_USD = 0.012

function comparePkrVsInrInSort(a, b) {
  const pa = (a.tCurr || '').toLowerCase()
  const pb = (b.tCurr || '').toLowerCase()
  if (pa === 'pkr' && pb === 'inr') {
    const d = Math.abs(a.usdEff - b.usdEff)
    if (d <= PKR_INR_MODEL_TIE_USD) return -1
    return a.usdEff - b.usdEff
  }
  if (pa === 'inr' && pb === 'pkr') {
    const d = Math.abs(a.usdEff - b.usdEff)
    if (d <= PKR_INR_MODEL_TIE_USD) return 1
    return a.usdEff - b.usdEff
  }
  return null
}

/**
 * Sortierung für Session-Probes:
 * 1) Fiat vor Crypto (PKR/RUB/… vor LTC/DOGE; Stablecoins USDC/USDT sind hier kein „Fiat“-Probe-Pool — siehe allowedFiat-Filter)
 * 2) niedrigster effektiver USD-Bet (nach Rundung)
 * 3) bei ~gleichem USD: Fiat-Priorität (PKR vor ARS), dann bevorzugte Zielwährung
 * 4) Source-Währung kann optional hart priorisiert werden (Wallet-Safety)
 */
function sortTargetCandidatesForProbe(allowedList, rates, minBetUsd, preferred, sourceCurrencyPreferred = '') {
  const pref = (preferred || 'usd').toLowerCase()
  const sourcePref = String(sourceCurrencyPreferred || '').toLowerCase()
  const candidates = []
  for (const tCurr of allowedList) {
    const rate = getRateForCurrency(rates, tCurr)
    if (!rate || rate <= 0) continue
    const usdEff = effectiveUsdAfterRounding(minBetUsd, rate, tCurr)
    if (usdEff == null || !Number.isFinite(usdEff)) continue
    const excess = usdEff - minBetUsd
    candidates.push({ tCurr, excess, fiat: isFiat(tCurr), usdEff })
  }
  if (candidates.length === 0) return []
  candidates.sort((a, b) => {
    if (sourcePref) {
      const aIsSource = a.tCurr === sourcePref
      const bIsSource = b.tCurr === sourcePref
      if (aIsSource !== bIsSource) return aIsSource ? -1 : 1
    }
    if (a.fiat !== b.fiat) return a.fiat ? -1 : 1
    const pkrInr = comparePkrVsInrInSort(a, b)
    if (pkrInr !== null) return pkrInr
    const du = a.usdEff - b.usdEff
    if (Math.abs(du) > USD_EFF_TIE_EPS) return du
    const ra = fiatProbeRank(a.tCurr)
    const rb = fiatProbeRank(b.tCurr)
    if (ra !== rb) return ra - rb
    if (a.tCurr === pref) return -1
    if (b.tCurr === pref) return 1
    return a.usdEff - b.usdEff
  })
  return candidates.map((c) => c.tCurr)
}

/** Pause zwischen Session-Probes gegen „Please slow down“ / Rate-Limits */
const SESSION_PROBE_DELAY_MS = 400
/**
 * Extra per-run pause after a successful spin (in addition to account-wide pace gate).
 * Account soft budget ~8/s is enforced via waitCasinoAccountPace before placeBet.
 */
const HUNTER_SPIN_DELAY_MS = 0
/** Nach RGS play/end-round vor GraphQL `rotateSeed`: Monolith-Sync; zu niedrig → Fehler, zu hoch → unnötig langsam. */
const STAKE_RGS_FAIRNESS_AFTER_SPIN_MS = 500
/** Voller Wechsel (rotate + neue Session): so viele Versuche bei Fehler, bevor abgebrochen wird. */
const STAKE_RGS_SEED_RESET_SWITCH_ATTEMPTS = 4
/** Nach Session-Timeout / abgelaufener Session: 2–3s Pause, dann `startSession` + weiter spinnen (max. Versuche). */
const SESSION_TIMEOUT_RECOVERY_DELAY_MS = 2500
const SESSION_TIMEOUT_RECOVERY_MAX = 5
/** Probe-Candidates: kein harter Stablecoin-Ausschluss mehr (USDC/USDT-Funding häufig). */
const AUTO_PROBE_EXCLUDED_CURRENCIES = new Set()

/**
 * MinBet → Einsatz inkl. Bet-Levels; usdAt = effektiver USD-Wert des gewählten Levels.
 */
function computeBetFromMinBetAndSession(session, tCurr, rate, minBetUsd) {
  let targetBetUnits = minBetUsd / rate
  if (ZERO_DECIMAL_CURRENCIES.includes(tCurr)) {
    targetBetUnits = Math.ceil(targetBetUnits)
  } else if (isFiat(tCurr) || isGoldCoinCurrency(tCurr)) {
    targetBetUnits = Math.ceil(targetBetUnits * 100) / 100
  } else {
    targetBetUnits = Math.ceil(targetBetUnits * 1e8) / 1e8
  }
  let betAmount = toMinor(targetBetUnits, tCurr)
  const betLevels = Array.isArray(session?.betLevels) ? session.betLevels.slice().sort((a, b) => a - b) : []
  if (betLevels.length) {
    const bestLevel = pickSmallestBetLevelForMinUsd(betLevels, tCurr, rate, minBetUsd)
    if (bestLevel != null) {
      betAmount = bestLevel
    } else {
      const nextLevel = betLevels.find((lvl) => lvl >= betAmount)
      if (nextLevel != null) betAmount = nextLevel
    }
  }
  const usdAt = toUnits(betAmount, tCurr) * rate
  return { betAmount, usdAt }
}

function getAllowedTargetCurrenciesForSlot(providerId) {
  const list = PROVIDER_CURRENCIES[providerId] || PROVIDER_CURRENCIES.stakeEngine
  const allowed = new Set(list.map((c) => c.toLowerCase()))
  return HUNTER_TARGET_CANDIDATES.filter((c) => allowed.has(c))
}

function getProbeTargetCurrencies(candidates) {
  const list = Array.isArray(candidates)
    ? candidates.map((c) => String(c || '').toLowerCase()).filter(Boolean)
    : []
  return Array.from(new Set(list))
}

/** Kleinster Bet-Level in Minor, der minBetUsd (USD) noch erfüllt. */
function pickSmallestBetLevelForMinUsd(betLevels, tCurr, rate, minBetUsd) {
  if (!Array.isArray(betLevels) || betLevels.length === 0) return null
  const sorted = [...betLevels].sort((a, b) => a - b)
  let best = null
  let bestUsd = Infinity
  for (const lvl of sorted) {
    const usd = toUnits(lvl, tCurr) * rate
    if (usd + 1e-9 >= minBetUsd) {
      if (usd < bestUsd - 1e-9) {
        bestUsd = usd
        best = lvl
      }
    }
  }
  return best
}

/**
 * fetchChallengeList liefert verschachtelt `game: { slug, name, … }`.
 * fetchAllChallenges mappt auf gameSlug/gameName – der Hunter nutzt Rohlisten, daher vereinheitlichen.
 */
function normalizeChallengeRow(c) {
  if (!c) return c
  const slug = c.gameSlug || c.game?.slug
  const name = c.gameName || c.game?.name
  const providerGroupSlug = extractProviderGroupSlug(c.game)
  return {
    ...c,
    gameSlug: slug,
    gameName: name != null && String(name).trim() !== '' ? name : slug,
    providerGroupSlug,
  }
}

const BEST_MULTI_STORAGE_KEY = 'slotbot_hunter_best_multi_by_slug'
/** Lifetime: Share-ID zum höchsten jemals getroffenen Multi pro Slot (nur houseBets). */
const BEST_BET_ID_OVERALL_KEY = 'slotbot_hunter_best_betid_by_slug'
const CHALLENGE_HITS_STORAGE_KEY = 'slotbot_hunter_challenge_hits'
const PROBE_RANKING_STORAGE_KEY = 'slotbot_hunter_probe_rankings_v1'

function persistChallengeHitRecord(entry) {
  try {
    const raw = localStorage.getItem(CHALLENGE_HITS_STORAGE_KEY)
    const arr = raw ? JSON.parse(raw) : []
    if (!Array.isArray(arr)) return
    arr.unshift({ ...entry, at: Date.now() })
    localStorage.setItem(CHALLENGE_HITS_STORAGE_KEY, JSON.stringify(arr.slice(0, 500)))
  } catch (_) {}
}

function loadBestMultiMap() {
  try {
    const raw = localStorage.getItem(BEST_MULTI_STORAGE_KEY)
    if (!raw) return {}
    const o = JSON.parse(raw)
    if (!o || typeof o !== 'object') return {}
    return o
  } catch {
    return {}
  }
}

function persistBestMultiMap(map) {
  try {
    localStorage.setItem(BEST_MULTI_STORAGE_KEY, JSON.stringify(map))
  } catch (_) {}
}

function loadBestBetIdMap() {
  try {
    const raw = localStorage.getItem(BEST_BET_ID_OVERALL_KEY)
    if (!raw) return {}
    const o = JSON.parse(raw)
    if (!o || typeof o !== 'object') return {}
    const next = {}
    let dirty = false
    for (const [k, v] of Object.entries(o)) {
      if (typeof v !== 'string' || !String(v).trim()) continue
      const t = String(v).trim()
      if (isPersistableStakeHouseBetShareId(t)) next[k] = t
      else dirty = true
    }
    if (dirty) {
      try {
        localStorage.setItem(BEST_BET_ID_OVERALL_KEY, JSON.stringify(next))
      } catch (_) {}
    }
    return next
  } catch {
    return {}
  }
}

function persistBestBetIdMap(map) {
  try {
    localStorage.setItem(BEST_BET_ID_OVERALL_KEY, JSON.stringify(map))
  } catch (_) {}
}

function loadProbeRankingMap() {
  try {
    const raw = localStorage.getItem(PROBE_RANKING_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const out = {}
    for (const [k, list] of Object.entries(parsed)) {
      if (!k || !Array.isArray(list)) continue
      const clean = list
        .map((x) => ({
          tCurr: String(x?.tCurr || '').toLowerCase(),
          usdAt: Number(x?.usdAt),
        }))
        .filter((x) => x.tCurr && Number.isFinite(x.usdAt) && x.usdAt > 0)
        .slice(0, 40)
      if (clean.length > 0) out[k] = clean
    }
    return out
  } catch {
    return {}
  }
}

function persistProbeRankingMap(map) {
  try {
    localStorage.setItem(PROBE_RANKING_STORAGE_KEY, JSON.stringify(map || {}))
  } catch (_) {}
}

/** Lifetime-Rekord-Multi für Slug (Storage + optional React-State-Ref). */
function getOverallBestMultiForSlug(slug, bestMultiBySlotRefObj) {
  if (!slug) return 0
  const fromLs = Number(loadBestMultiMap()[slug])
  const fromRef = bestMultiBySlotRefObj && bestMultiBySlotRefObj[slug] != null ? Number(bestMultiBySlotRefObj[slug]) : 0
  return Math.max(Number.isFinite(fromLs) ? fromLs : 0, Number.isFinite(fromRef) ? fromRef : 0)
}

/** House-Match gehört zum Lifetime-Rekord (gleicher Multi wie bestRecord)? → Overall-Bet-ID speichern. */
function shouldPersistOverallBetId(slug, storageSlug, spinMulti, bestMultiBySlotRefObj) {
  const key = storageSlug || slug
  if (!key || spinMulti == null || !Number.isFinite(Number(spinMulti))) return false
  const best = getOverallBestMultiForSlug(key, bestMultiBySlotRefObj)
  if (best <= 0) return false
  const tol = Math.max(0.03, best * 0.025)
  return Number(spinMulti) + tol >= best
}

const HUNTER_FILTER_STORAGE_KEY = 'slotbot_hunter_filter_settings'

const DEFAULT_HUNTER_FILTERS = {
  minMinBet: 0,
  maxMinBet: 0.2,
  minPrizeUsd: 5,
  sourceCurrency: 'xrp',
  targetCurrency: 'usd',
  maxParallel: 1,
  stopLoss: 0,
  stopProfit: 0,
  /** Per Kurs+Rundung kleinste USD-Überschreitung über minBet; nach Session: kleinster passender betLevel */
  autoOptimalTargetCurrency: true,
  /** Stake-Engine-Slots: Seed nach so vielen Spins wechseln, 0 = aus. */
  seedEvery: 0,
}

function clampHunterInt(n, min, max) {
  const v = parseInt(String(n), 10)
  if (Number.isNaN(v)) return min
  return Math.min(max, Math.max(min, v))
}

function normalizeHunterFilterObject(o) {
  if (!o || typeof o !== 'object') return { ...DEFAULT_HUNTER_FILTERS }
  const src = String(o.sourceCurrency || DEFAULT_HUNTER_FILTERS.sourceCurrency).toLowerCase()
  const tgt = String(o.targetCurrency || DEFAULT_HUNTER_FILTERS.targetCurrency).toLowerCase()
  return {
    minMinBet: Number.isFinite(Number(o.minMinBet)) ? Number(o.minMinBet) : DEFAULT_HUNTER_FILTERS.minMinBet,
    maxMinBet: Number.isFinite(Number(o.maxMinBet)) ? Number(o.maxMinBet) : DEFAULT_HUNTER_FILTERS.maxMinBet,
    minPrizeUsd: Number.isFinite(Number(o.minPrizeUsd)) ? Number(o.minPrizeUsd) : DEFAULT_HUNTER_FILTERS.minPrizeUsd,
    sourceCurrency: src || DEFAULT_HUNTER_FILTERS.sourceCurrency,
    targetCurrency: tgt || DEFAULT_HUNTER_FILTERS.targetCurrency,
    maxParallel: clampHunterInt(o.maxParallel, 1, CHALLENGE_PARALLEL_SLIDER_MAX),
    stopLoss: Math.abs(Number(o.stopLoss) || 0),
    stopProfit: Math.abs(Number(o.stopProfit) || 0),
    autoOptimalTargetCurrency:
      typeof o.autoOptimalTargetCurrency === 'boolean'
        ? o.autoOptimalTargetCurrency
        : DEFAULT_HUNTER_FILTERS.autoOptimalTargetCurrency,
    seedEvery: clampHunterInt(o.seedEvery ?? 0, 0, 100000),
  }
}

/** Nur Filter-Felder (ohne id/name) für Vorlagen */
function pickHunterFilters(record) {
  if (!record || typeof record !== 'object') return { ...DEFAULT_HUNTER_FILTERS }
  const { id: _id, name: _name, ...rest } = record
  return normalizeHunterFilterObject(rest)
}

const HUNTER_USER_PRESETS_KEY = 'slotbot_hunter_user_presets_v1'

function loadUserPresets() {
  try {
    const raw = localStorage.getItem(HUNTER_USER_PRESETS_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .filter((p) => p && typeof p === 'object' && String(p.name || '').trim())
      .map((p) => {
        const id = String(p.id || '').trim() || `u-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
        const name = String(p.name).trim().slice(0, 80)
        const filters = pickHunterFilters(p)
        return { id, name, ...filters }
      })
  } catch {
    return []
  }
}

function persistUserPresets(list) {
  try {
    localStorage.setItem(HUNTER_USER_PRESETS_KEY, JSON.stringify(list))
  } catch (_) {}
}

function loadHunterFilters() {
  try {
    const raw = localStorage.getItem(HUNTER_FILTER_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_HUNTER_FILTERS }
    const o = JSON.parse(raw)
    if (!o || typeof o !== 'object') return { ...DEFAULT_HUNTER_FILTERS }
    return normalizeHunterFilterObject(o)
  } catch {
    return { ...DEFAULT_HUNTER_FILTERS }
  }
}

function saveHunterFilters(payload) {
  try {
    localStorage.setItem(HUNTER_FILTER_STORAGE_KEY, JSON.stringify(payload))
  } catch (_) {}
}

/** Einmal beim Modul-Load – konsistente Startwerte für alle useState-Felder */
const hunterFiltersInitial = loadHunterFilters()

export default function AutoChallengeHunter({
  accessToken,
  webSlots = [],
  onDiscoveredSlots,
  onSelectChallenge,
  onHubStatsChange,
}) {
  const t = useT()
  const preferredSite = useStakeSiteStore((s) => s.preferredSite)
  const isEuGoldCoins = preferredSite === 'eu'
  const [settings, setSettings] = useState(hunterFiltersInitial)
  const { minMinBet, maxMinBet, minPrizeUsd, sourceCurrency, targetCurrency, autoOptimalTargetCurrency } = settings
  const changeSettings = useCallback((part) => setSettings((prev) => ({ ...prev, ...part })), [])
  const field = (name) => [settings[name], (value) => changeSettings({ [name]: value })]
  /** Laufende Läufe lesen Grenzen und Seed-Wechsel hier, damit Änderungen sofort gelten. */
  const settingsRef = useRef(settings)
  /** Neue Challenges laden, passende einreihen und spielen. */
  const [auto, setAuto] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [userPresets, setUserPresets] = useState(loadUserPresets)

  useEffect(() => {
    settingsRef.current = settings
    saveHunterFilters(settings)
  }, [settings])

  /** Dropdown: gleiche Kandidaten wie Session-Probes (stakeEngine). EU: nur GC/SC. */
  const hunterTargetCurrencyOptions = useMemo(() => {
    if (isEuGoldCoins) return EU_CURRENCIES.map((c) => c.value)
    const allowed = getAllowedTargetCurrenciesForSlot('stakeEngine')
    const probeCandidates = getProbeTargetCurrencies(allowed)
    return [...probeCandidates].sort((a, b) => a.localeCompare(b))
  }, [isEuGoldCoins])

  // Stake.eu: one wallet currency — source === target (GC or SC).
  // Stake.com: never keep leftover gold/sweeps from a previous .eu session (stale localStorage).
  useEffect(() => {
    if (isEuGoldCoins) {
      const next = isEuGoldCoinCode(sourceCurrency) ? sourceCurrency : 'sweeps'
      if (sourceCurrency !== next || targetCurrency !== next || autoOptimalTargetCurrency) {
        changeSettings({ sourceCurrency: next, targetCurrency: next, autoOptimalTargetCurrency: false })
      }
      return
    }
    if (isEuGoldCoinCode(sourceCurrency)) changeSettings({ sourceCurrency: DEFAULT_HUNTER_FILTERS.sourceCurrency })
    if (isEuGoldCoinCode(targetCurrency)) changeSettings({ targetCurrency: DEFAULT_HUNTER_FILTERS.targetCurrency })
  }, [isEuGoldCoins, sourceCurrency, targetCurrency, autoOptimalTargetCurrency, changeSettings])

  const [challenges, setChallenges] = useState([])
  const [difficultyByChallengeId, setDifficultyByChallengeId] = useState({})
  const [difficultyLoadingIds, setDifficultyLoadingIds] = useState(() => new Set())
  const difficultyByChallengeIdRef = useRef({})
  useEffect(() => {
    difficultyByChallengeIdRef.current = difficultyByChallengeId
  }, [difficultyByChallengeId])
  const [queue, setQueue] = useState([])
  const queueRef = useRef([])
  useEffect(() => {
    queueRef.current = queue
  }, [queue])
  const [activeRuns, setActiveRuns] = useState({})
  const [rates, setRates] = useState({})
  const ratesRef = useRef(rates)
  useEffect(() => {
    ratesRef.current = rates
  }, [rates])

  /** Filled after flush helpers exist — houseBets may top up Net when multi > booked win. */
  const applyHouseBetKpiWinDeltaRef = useRef(null)
  const [logs, setLogs] = useState([])
  const [lastRefresh, setLastRefresh] = useState(null)
  const [totalSessionStats, setTotalSessionStats] = useState({ wagered: 0, payout: 0, profit: 0 })
  const totalSessionStatsRef = useRef({ wagered: 0, payout: 0, profit: 0 })
  const sessionStatsUiDirtyRef = useRef(false)
  const ENABLE_SESSION_NET_CHART = true
  const sessionNetBufferRef = useRef(new ProfitCircularBuffer(PROFIT_CHART_CAPACITY))
  const sessionNetTotalSpinsRef = useRef(0)
  const sessionSpinStartMsRef = useRef(null)
  const [sessionBetsPerSec, setSessionBetsPerSec] = useState(0)
  /** Session-only best multi per slot (resets with session stats — not lifetime map). */
  const [sessionBestMultiBySlot, setSessionBestMultiBySlot] = useState({})
  const sessionBestMultiBySlotRef = useRef({})
  const bumpSessionBestMulti = useCallback((slug, multi, name) => {
    const key = String(slug || '').toLowerCase()
    const m = Number(multi)
    if (!key || !Number.isFinite(m) || m <= 0) return
    const prev = sessionBestMultiBySlotRef.current[key]
    const prevM = Number(prev?.multi) || 0
    if (m <= prevM + 1e-9) return
    sessionBestMultiBySlotRef.current = {
      ...sessionBestMultiBySlotRef.current,
      [key]: { multi: m, name: name || prev?.name || key },
    }
    setSessionBestMultiBySlot({ ...sessionBestMultiBySlotRef.current })
  }, [])
  const [sessionNetSeriesVersion, setSessionNetSeriesVersion] = useState(0)
  const [sessionNetSpinCount, setSessionNetSpinCount] = useState(0)
  const sessionNetChartFlushTimerRef = useRef(null)
  const sessionNetSeriesSnapshot = useMemo(
    () => sessionNetBufferRef.current.toChartSeries(),
    [sessionNetSeriesVersion]
  )
  /** Höchster getroffener Multiplikator pro Slot-Slug (persistiert). */
  const [bestMultiBySlot, setBestMultiBySlot] = useState(() => loadBestMultiMap())

  useEffect(() => {
    if (typeof onHubStatsChange !== 'function') return
    const running = Object.values(activeRuns).filter((run) => run?.status === 'running').length
    const failed = Object.values(activeRuns).filter((run) => run?.status === 'failed' || run?.status === 'error').length
    const completed = Object.values(activeRuns).filter((run) => run?.status === 'target_hit' || run?.status === 'completed').length
    const bestMulti = Object.values(bestMultiBySlot).reduce((max, value) => {
      const n = Number(value)
      return Number.isFinite(n) ? Math.max(max, n) : max
    }, 0)
    onHubStatsChange({
      source: 'casino',
      queued: queue.length,
      running,
      armed: auto,
      failed,
      completed,
      bestMulti,
      profitUsd: Number(totalSessionStats.profit) || 0,
      betsPerSec: Number(sessionBetsPerSec) || 0,
      ts: Date.now(),
    })
  }, [queue.length, activeRuns, auto, bestMultiBySlot, totalSessionStats.profit, sessionBetsPerSec, onHubStatsChange])

  const setBestMultiBySlotRef = useRef(setBestMultiBySlot)
  setBestMultiBySlotRef.current = setBestMultiBySlot
  const bestMultiBySlotRef = useRef(bestMultiBySlot)
  useEffect(() => {
    bestMultiBySlotRef.current = bestMultiBySlot
  }, [bestMultiBySlot])
  /** Pro Run: max. Multi — wird mit houseBets bestätigt (wie bestMultiRun im State nach WS). */
  const runBestMultiSyncRef = useRef({})
  /** Memoized measured ranking from first probe pass: [{ tCurr, usdAt }] sorted by real effective USD. */
  const challengeProbeRankingRef = useRef(loadProbeRankingMap())
  useEffect(() => {
    const next = {}
    for (const run of Object.values(activeRuns)) {
      if (run?.status !== 'running' || !run.slotSlug) continue
      const m = Number(run.targetMultiplier)
      if (!Number.isFinite(m) || m <= 0) continue
      const slug = run.slotSlug
      if (!next[slug]) next[slug] = []
      next[slug].push(m)
    }
    for (const k of Object.keys(next)) {
      next[k] = [...new Set(next[k])].sort((a, b) => a - b)
    }
    setHunterSlotTargets(next)
  }, [activeRuns])

  useEffect(() => {
    const hasRunningChallenges =
      auto ||
      queue.length > 0 ||
      Object.values(activeRuns).some((run) => run?.status === 'running')
    try {
      window.dispatchEvent(
        new CustomEvent('challenge-running-status', {
          detail: { running: hasRunningChallenges },
        })
      )
    } catch (_) {}
    return () => {
      try {
        window.dispatchEvent(
          new CustomEvent('challenge-running-status', {
            detail: { running: false },
          })
        )
      } catch (_) {}
    }
  }, [auto, queue, activeRuns])

  const maxParallelClamped = Math.min(CHALLENGE_PARALLEL_SLIDER_MAX, Math.max(1, settings.maxParallel))

  const runnersRef = useRef({})
  /** Schutz gegen doppelte Verbuchung desselben Rounds innerhalb eines Runs (z. B. Retry/Timing-Rennen). */
  const seenRoundKeysByRunRef = useRef({})
  /** FIFO zu `seenRoundKeysByRunRef`: älteste Keys verwerfen, sobald Obergrenze erreicht (Speicher bei Langläufern). */
  const seenRoundOrderByRunRef = useRef({})
  const processedIdsRef = useRef(new Set())
  /** Challenge-IDs, die der Nutzer per „Aus Liste“ o. Ä. aus dem Hunt genommen hat – nicht erneut auto-einreihen. */
  const dismissedChallengeIdsRef = useRef(new Set())
  const activeRunsUiDirtyRef = useRef(false)
  const activeRunsRef = useRef(activeRuns)
  if (!activeRunsUiDirtyRef.current) {
    activeRunsRef.current = activeRuns
  }
  const activeRunsUiFlushTimerRef = useRef(null)
  const flushActiveRunsToReact = useCallback(() => {
    if (activeRunsUiFlushTimerRef.current != null) {
      clearTimeout(activeRunsUiFlushTimerRef.current)
      activeRunsUiFlushTimerRef.current = null
    }
    let didFlush = false
    if (activeRunsUiDirtyRef.current) {
      activeRunsUiDirtyRef.current = false
      // Ref is source of truth while dirty — never drop runs that only exist in React.
      setActiveRuns({ ...(activeRunsRef.current || {}) })
      didFlush = true
    }
    if (sessionStatsUiDirtyRef.current) {
      sessionStatsUiDirtyRef.current = false
      setTotalSessionStats({ ...totalSessionStatsRef.current })
      const spins = sessionNetTotalSpinsRef.current
      const startMs = sessionSpinStartMsRef.current
      if (spins > 0 && startMs != null) {
        const elapsedSec = Math.max(0.001, (Date.now() - startMs) / 1000)
        setSessionBetsPerSec(spins / elapsedSec)
      } else {
        setSessionBetsPerSec(0)
      }
      didFlush = true
    }
    if (!didFlush) return
  }, [])
  const scheduleActiveRunsUiFlush = useCallback(
    (opts = {}) => {
      activeRunsUiDirtyRef.current = true
      if (opts.immediate) {
        flushActiveRunsToReact()
        return
      }
      if (activeRunsUiFlushTimerRef.current != null) return
      const flushMs = isChallengeHubResourceMode()
        ? HUNTER_ACTIVE_RUNS_UI_FLUSH_MS_RESOURCE
        : HUNTER_ACTIVE_RUNS_UI_FLUSH_MS
      activeRunsUiFlushTimerRef.current = setTimeout(() => {
        activeRunsUiFlushTimerRef.current = null
        flushActiveRunsToReact()
      }, flushMs)
    },
    [flushActiveRunsToReact]
  )
  /** Create/replace a run in the ref first so a delayed flush cannot wipe a brand-new card. */
  const upsertActiveRunInRef = useCallback(
    (runId, runData, { immediate = true } = {}) => {
      const rid = String(runId || '')
      if (!rid || !runData || typeof runData !== 'object') return
      activeRunsRef.current = { ...(activeRunsRef.current || {}), [rid]: runData }
      scheduleActiveRunsUiFlush({ immediate })
    },
    [scheduleActiveRunsUiFlush]
  )
  const patchActiveRunInRef = useCallback((runId, patch) => {
    const rid = String(runId || '')
    if (!rid || !patch || typeof patch !== 'object') return
    const ar = activeRunsRef.current || {}
    const run = ar[rid]
    if (!run) return
    activeRunsRef.current = { ...ar, [rid]: { ...run, ...patch } }
    activeRunsUiDirtyRef.current = true
  }, [])
  const removeActiveRunFromRef = useCallback(
    (runId, { immediate = true } = {}) => {
      const rid = String(runId || '')
      if (!rid) return
      const ar = { ...(activeRunsRef.current || {}) }
      delete ar[rid]
      activeRunsRef.current = ar
      scheduleActiveRunsUiFlush({ immediate })
    },
    [scheduleActiveRunsUiFlush]
  )
  applyHouseBetKpiWinDeltaRef.current = (runId, deltaWinMinor, currency, rate) => {
    const rid = String(runId || '')
    const deltaMinor = Number(deltaWinMinor)
    if (!rid || !Number.isFinite(deltaMinor) || deltaMinor <= 0) return
    const curr = String(currency || 'usd').toLowerCase()
    const delta = buildUsdSpinDelta(0, deltaMinor, curr, { ...ratesRef.current, ...(rate > 0 ? { [curr]: rate } : {}) })
    if (!delta || !Number.isFinite(delta.payout) || delta.payout <= 0) return
    const ts = totalSessionStatsRef.current
    totalSessionStatsRef.current = {
      wagered: ts.wagered,
      payout: ts.payout + delta.payout,
      profit: ts.profit + delta.payout,
    }
    totalStatsRef.current = totalSessionStatsRef.current
    sessionStatsUiDirtyRef.current = true
    const run = activeRunsRef.current?.[rid]
    if (run) {
      activeRunsRef.current = {
        ...(activeRunsRef.current || {}),
        [rid]: {
          ...run,
          wonUsd: (Number(run.wonUsd) || 0) + delta.payout,
        },
      }
      activeRunsUiDirtyRef.current = true
    }
    scheduleActiveRunsUiFlush()
  }
  const resolveChallengeSlugById = useCallback(
    (challengeId) => {
      const row = (challenges || []).find((c) => String(c?.id || '') === String(challengeId || ''))
      return String(row?.gameSlug || row?.game?.slug || '').toLowerCase()
    },
    [challenges]
  )
  const getNextCurrencySlotIndexForGroup = useCallback(
    (queueSnapshot, challengeId, sourceCurrencyOverride = null, slotSlugOverride = null) => {
      const sourceKey = String(sourceCurrencyOverride || sourceCurrency || 'usd').toLowerCase()
      const targetSlug = String(slotSlugOverride || resolveChallengeSlugById(challengeId)).toLowerCase()
      if (!targetSlug) return 0

      let maxIdx = -1
      const qList = Array.isArray(queueSnapshot) ? queueSnapshot : []
      for (const item of qList) {
        const n = normalizeQueueItem(item)
        const qSource = String(n.sourceCurrency || sourceKey).toLowerCase()
        if (qSource !== sourceKey) continue
        const qSlug = String(n.slotSlug || resolveChallengeSlugById(n.challengeId)).toLowerCase()
        if (qSlug !== targetSlug) continue
        const idx = Number(n.currencySlotIndex)
        if (Number.isFinite(idx)) maxIdx = Math.max(maxIdx, Math.floor(idx))
      }

      for (const run of Object.values(activeRunsRef.current || {})) {
        const runSource = String(run?.runSourceCurrency || sourceKey).toLowerCase()
        if (runSource !== sourceKey) continue
        const runSlug = String(run?.slotSlug || '').toLowerCase()
        if (runSlug !== targetSlug) continue
        const idx = Number(run?.currencySlotIndex)
        if (Number.isFinite(idx)) maxIdx = Math.max(maxIdx, Math.floor(idx))
      }

      return maxIdx + 1
    },
    [resolveChallengeSlugById, sourceCurrency]
  )
  const buildQueueItemForChallenge = useCallback(
    (challengeId, queueSnapshot, forcedTargetCurrency = null, sourceCurrencyOverride = null, slotSlugOverride = null) => {
      let src = String(sourceCurrencyOverride || sourceCurrency || DEFAULT_HUNTER_FILTERS.sourceCurrency).toLowerCase()
      if (!isEuGoldCoins && isEuGoldCoinCode(src)) src = DEFAULT_HUNTER_FILTERS.sourceCurrency
      let forced =
        forcedTargetCurrency != null && String(forcedTargetCurrency).trim()
          ? String(forcedTargetCurrency).toLowerCase()
          : null
      if (!isEuGoldCoins && forced && isEuGoldCoinCode(forced)) forced = null
      const slug = String(slotSlugOverride || resolveChallengeSlugById(challengeId)).toLowerCase()
      const slotIndex = getNextCurrencySlotIndexForGroup(queueSnapshot, challengeId, src, slug)
      return {
        runId: generateHunterRunId(),
        challengeId,
        currencySlotIndex: slotIndex,
        sourceCurrency: src,
        slotSlug: slug || null,
        stakeRgsSeedResetEvery: 0,
        ...(forced ? { forcedTargetCurrency: forced } : {}),
      }
    },
    [getNextCurrencySlotIndexForGroup, isEuGoldCoins, resolveChallengeSlugById, sourceCurrency]
  )
  const sessionTop = useMemo(
    () => Object.values(sessionBestMultiBySlot).reduce((top, row) => (row.multi > (top?.multi || 0) ? row : top), null),
    [sessionBestMultiBySlot]
  )
  const totalStatsRef = useRef(totalSessionStats)
  if (!sessionStatsUiDirtyRef.current) {
    totalSessionStatsRef.current = totalSessionStats
  }
  totalStatsRef.current = totalSessionStatsRef.current
  const scheduleSessionNetChartFlush = useCallback(() => {
    if (!ENABLE_SESSION_NET_CHART) return
    if (sessionNetChartFlushTimerRef.current != null) return
    sessionNetChartFlushTimerRef.current = setTimeout(() => {
      sessionNetChartFlushTimerRef.current = null
      setSessionNetSeriesVersion((v) => v + 1)
      setSessionNetSpinCount(sessionNetTotalSpinsRef.current)
    }, 220)
  }, [ENABLE_SESSION_NET_CHART])
  /** Stabil für refreshChallenges-Deps: sonst ändert sich webSlots bei jeder Discovery → useEffect feuert endlos. */
  const webSlotsRef = useRef(webSlots)
  webSlotsRef.current = webSlots
  const onDiscoveredSlotsRef = useRef(onDiscoveredSlots)
  onDiscoveredSlotsRef.current = onDiscoveredSlots

  useEffect(() => {
    const persisted = getHunterState()
    processedIdsRef.current = new Set(persisted.processedIds || [])
    dismissedChallengeIdsRef.current = new Set(persisted.dismissedIds || [])
  }, [])

  useEffect(() => {
    return () => {
      if (sessionNetChartFlushTimerRef.current != null) {
        clearTimeout(sessionNetChartFlushTimerRef.current)
        sessionNetChartFlushTimerRef.current = null
      }
      if (activeRunsUiFlushTimerRef.current != null) {
        clearTimeout(activeRunsUiFlushTimerRef.current)
        activeRunsUiFlushTimerRef.current = null
      }
      flushActiveRunsToReact()
      void flushHunterBetHistory()
    }
  }, [flushActiveRunsToReact])

  useEffect(() => {
    const persist = () => {
      saveHunterState(
        Array.from(processedIdsRef.current || []),
        Array.from(dismissedChallengeIdsRef.current || [])
      )
    }
    persist()
    const id = setInterval(persist, 2500)
    return () => {
      clearInterval(id)
      persist()
    }
  }, [])

  // Debug/Test: in Challenge-Mode Subscription unabhängig von SlotControl sichtbar machen
  // (SlotControl wird im "challenges"-Tab typischerweise nicht gemountet.)
  /** Nach placeBet: Pending pro runId; houseBets-Match strikt innerhalb des Laufs, Konflikt → ältestes `at`. */
  const pendingHouseBetMatchRef = useRef({})
  /** Pro Run monoton steigend — ordnet Pending-Spins zu, Fallback nur wenn `${runId}:${seq}` nicht gematcht. */
  const hunterSpinSeqByRunRef = useRef({})
  /** Pro Spin: Fallback-Timer für HTTP-Best-Multi; bei houseBets-Match canceln (sonst stapeln sich 100k+ Timer). */
  const houseBetDeferredUiTimersRef = useRef(new Map())

  // houseBets Updates kommen sehr häufig.
  // Damit React keine "message handler took Xms"-Violations auslöst (und wir weniger UI/Storage churn haben),
  // enqueue wir Events und verarbeiten sie gebündelt in einem Worker-Tick.
  const houseBetEventQueueRef = useRef([])
  const houseBetWorkerScheduledRef = useRef(false)
  /** Race WS vor HTTP: houseBet kurz puffern, nach Pending-Push erneut matchen. */
  const houseBetRetryBufferRef = useRef([])
  const scheduleHouseBetWorkerRef = useRef(() => {})
  const logBufferRef = useRef([])
  const logFlushTimerRef = useRef(null)

  const flushLogsNow = useCallback(() => {
    if (logBufferRef.current.length === 0) return
    const sel = window.getSelection?.()
    const anchor = sel?.anchorNode
    const anchorEl = anchor?.nodeType === 1 ? anchor : anchor?.parentElement
    if (sel && !sel.isCollapsed && anchorEl?.closest?.('.kit-log')) {
      if (!logFlushTimerRef.current) {
        logFlushTimerRef.current = setTimeout(() => {
          logFlushTimerRef.current = null
          flushLogsNow()
        }, 300)
      }
      return
    }
    const buffered = logBufferRef.current.splice(0, logBufferRef.current.length)
    setLogs((prev) => [...buffered.reverse(), ...prev].slice(0, 100))
  }, [])

  const log = useCallback((de, en = de) => {
    logBufferRef.current.push(`${formatClock()}  ${getT()(de, en)}`)
    if (logFlushTimerRef.current) return
    logFlushTimerRef.current = setTimeout(() => {
      logFlushTimerRef.current = null
      flushLogsNow()
    }, 120)
  }, [flushLogsNow])

  const difficultyLoadingRef = useRef(new Set())
  const difficultyRetryCountRef = useRef({})
  const requestChallengeDifficulty = useCallback((challenge, { force = false } = {}) => {
    const cid = challenge?.id
    if (!cid) return
    const existing = difficultyByChallengeIdRef.current[cid]
    if (!force && existing && existing.grade !== 'unknown' && existing.grade !== 'error') return
    if (difficultyLoadingRef.current.has(cid)) return
    difficultyLoadingRef.current.add(cid)
    setDifficultyLoadingIds((prev) => {
      const next = new Set(prev)
      next.add(cid)
      return next
    })
    assessChallengeDifficulty(challenge, { force })
      .then((assessment) => {
        difficultyRetryCountRef.current[cid] = 0
        setDifficultyByChallengeId((prev) => ({ ...prev, [cid]: assessment }))
        if (assessment?.grade && assessment.grade !== 'unknown') {
          console.info('[StakeCruncher] difficulty', {
            challengeId: cid,
            slug: challenge?.gameSlug || challenge?.game?.slug,
            target: challenge?.targetMultiplier,
            grade: assessment.grade,
            hitProbability: assessment.hitProbability,
          })
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (isCruncherRateOrOverloadError(err)) {
          const tries = (difficultyRetryCountRef.current[cid] || 0) + 1
          difficultyRetryCountRef.current[cid] = tries
          if (tries <= 3) {
            console.warn('[StakeCruncher] busy — auto-retry in ~10s', {
              challengeId: cid,
              slug: challenge?.gameSlug || challenge?.game?.slug,
              error: msg,
              try: tries,
            })
            window.setTimeout(() => requestChallengeDifficulty(challenge, { force: true }), 10_000)
            return
          }
        }
        console.error('[StakeCruncher] difficulty request failed', {
          challengeId: cid,
          slug: challenge?.gameSlug || challenge?.game?.slug,
          target: challenge?.targetMultiplier,
          error: msg,
        })
        setDifficultyByChallengeId((prev) => ({
          ...prev,
          [cid]: {
            grade: 'error',
            label: 'Error',
            hint: msg,
            source: 'none',
            hitProbability: null,
            expectedSpins: null,
            maxMulti: null,
          },
        }))
      })
      .finally(() => {
        difficultyLoadingRef.current.delete(cid)
        setDifficultyLoadingIds((prev) => {
          const next = new Set(prev)
          next.delete(cid)
          return next
        })
      })
  }, [])

  useEffect(() => {
    for (const item of queue) {
      const n = normalizeQueueItem(item)
      const c = challenges.find((ch) => ch.id === n.challengeId)
      if (!c) continue
      const prev = difficultyByChallengeIdRef.current[c.id]
      requestChallengeDifficulty(c, { force: !prev || prev.grade === 'unknown' || prev.grade === 'error' })
    }
  }, [queue, challenges, requestChallengeDifficulty])

  useEffect(() => {
    clearDifficultyCache()
  }, [])

  useEffect(() => {
    return () => {
      if (logFlushTimerRef.current) {
        clearTimeout(logFlushTimerRef.current)
        logFlushTimerRef.current = null
      }
      flushLogsNow()
    }
  }, [flushLogsNow])

  useEffect(() => {
    return receiveHunts((hunt) => {
      const rows = hunt.games.map((game) => ({
        slotSlug: game.gameSlug,
        gameName: game.gameName,
        providerId: game.providerId,
        promoSource: hunt.promoSource,
        // Ohne Eintrag in der Bestenliste führt schon der erste Gewinn.
        targetMultiplier: game.targetMultiplier > 1 ? game.targetMultiplier : 1.01,
        beatLeader: game.beatLeader,
        minBetUsd: hunt.minBetUsd,
        challengeId: game.challengeId,
      }))
      if (!rows.length) return

      setChallenges((prev) => {
        let next = prev
        for (const row of rows) {
          const syntheticChallenge = {
            id: row.challengeId,
            title: `${row.gameName} (${row.promoSource})`,
            gameSlug: row.slotSlug,
            gameName: row.gameName,
            game: { slug: row.slotSlug, name: row.gameName, providerId: row.providerId },
            targetMultiplier: row.targetMultiplier,
            beatLeader: row.beatLeader === true,
            minBetUsd: row.minBetUsd,
            currency: 'usd',
            /** Steht nicht in der Liste von Stake und bleibt deshalb beim Neuladen erhalten. */
            ownEntry: true,
            active: true,
            completedAt: null,
            source: row.promoSource,
            createdAt: new Date().toISOString(),
          }
          next = [syntheticChallenge, ...next.filter((c) => String(c?.id || '') !== row.challengeId)]
        }
        return next
      })

      const waiting = new Set(queueRef.current.map((item) => normalizeQueueItem(item).challengeId))
      const added = rows.filter((row) => !waiting.has(row.challengeId))
      setQueue((prev) =>
        added.reduce(
          (q, row) => [...q, buildQueueItemForChallenge(row.challengeId, q, null, sourceCurrency, row.slotSlug)],
          prev
        )
      )

      for (const row of rows) {
        processedIdsRef.current.add(row.challengeId)
        dismissedChallengeIdsRef.current.delete(row.challengeId)
      }
      try {
        onDiscoveredSlotsRef.current?.(
          rows.map((row) => ({ slug: row.slotSlug, name: row.gameName, providerId: row.providerId }))
        )
      } catch {
        // ignore discovery sync errors
      }
      const names = added.map((row) => `${row.gameName} (${row.beatLeader ? '>' : ''}${formatTarget(row.targetMultiplier)})`)
      log(...(names.length > 0
        ? [`Aus den Aktionen eingereiht: ${names.join(', ')}`, `Queued from the promotions: ${names.join(', ')}`]
        : ['Die Slots dieser Aktion warten schon.', 'The slots of this promotion are already queued.']))
    })
  }, [log, buildQueueItemForChallenge, sourceCurrency])

  useEffect(() => {
    return attachHunterHouseBetCoordinator({
      accessToken,
      log,
      debugBetIdMatch: DEBUG_HUNTER_BETID_MATCH,
      refs: {
        pendingHouseBetMatchRef,
        houseBetEventQueueRef,
        houseBetWorkerScheduledRef,
        houseBetRetryBufferRef,
        scheduleHouseBetWorkerRef,
        activeRunsRef,
        activeRunsUiDirtyRef,
        runBestMultiSyncRef,
        houseBetDeferredUiTimersRef,
        bestMultiBySlotRef,
        setActiveRuns,
        setBestMultiBySlotRef,
        applyHouseBetKpiWinDeltaRef,
      },
      shouldPersistOverallBetId,
      loadBestBetIdMap,
      persistBestBetIdMap,
      persistBestMultiMap,
    })
  }, [accessToken, log])

  const savePreset = (name) => {
    const existing = userPresets.find((p) => p.name.toLowerCase() === name.toLowerCase())
    const entry = { ...settings, id: existing?.id || crypto.randomUUID(), name }
    const next = [...userPresets.filter((p) => p.id !== entry.id), entry]
    persistUserPresets(next)
    setUserPresets(next)
  }

  const deletePreset = (id) => {
    const next = userPresets.filter((p) => p.id !== id)
    persistUserPresets(next)
    setUserPresets(next)
  }

  const refreshChallenges = useCallback(async () => {
    if (!accessToken) return
    setLoading(true)
    setLoadError('')
    try {
      const newRates = await fetchCurrencyRates(accessToken)
      setRates(newRates)

      const scanResult = await fetchChallengeListMerged(accessToken)
      // Seiten können sich überschneiden
      const unique = [...new Map((scanResult.challenges || []).map((c) => [c.id, normalizeChallengeRow(c)])).values()]
      log(`${unique.length} Challenges geladen`, `${unique.length} challenges loaded`)
      const listed = new Set(unique.map((c) => c.id))
      setChallenges((prev) => [...prev.filter((c) => c.ownEntry && !listed.has(c.id)), ...unique])
      setLastRefresh(Date.now())

      // Abgebrochene Läufe bekommen beim nächsten Laden einen neuen Versuch.
      for (const run of Object.values(activeRunsRef.current)) {
        if (run?.status === 'failed') processedIdsRef.current.delete(run.challengeId)
      }

      // Neue Slots/Provider automatisch hinzufügen (Session-only)
      const slotsSnapshot = webSlotsRef.current || []
      const knownSlugs = new Set(slotsSnapshot.map((s) => s.slug))
      const addedSlots = addDiscoveredFromChallenges(unique, knownSlugs)
      if (addedSlots.length > 0) {
        log(`${addedSlots.length} neue Slots gefunden: ${addedSlots.map((s) => s.name).join(', ')}`, `${addedSlots.length} new slots found: ${addedSlots.map((s) => s.name).join(', ')}`)
        onDiscoveredSlotsRef.current?.(addedSlots)
      }

    } catch (err) {
      setLoadError(err.message)
      log(`Laden fehlgeschlagen: ${err.message}`, `Loading failed: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }, [accessToken, log])

  const createOwnChallenge = ({ slug, target, stake }) => {
    const slot = webSlots.find((s) => s.slug === slug)
    if (!slot) return
    const name = slot.name || slug
    const challenge = {
      id: `local:${slug}:${target.toFixed(2)}:${Date.now()}`,
      gameSlug: slug,
      gameName: name,
      game: { slug, name, providerId: slot.providerId || 'stakeEngine' },
      targetMultiplier: target,
      minBetUsd: stake,
      award: 0,
      currency: 'usd',
      active: true,
      completedAt: null,
      source: 'local',
      createdAt: new Date().toISOString(),
      ownEntry: true,
    }
    setChallenges((prev) => [challenge, ...prev])
    addToQueue([challenge])
    log(`Eigene Challenge eingereiht: ${name}, Ziel ${formatTarget(target)}, ab ${formatUsd(stake)}`, `Own challenge queued: ${name}, target ${formatTarget(target)}, from ${formatUsd(stake)}`)
  }

  useEffect(() => {
    if (!auto) return
    requestNotificationPermission()
    refreshChallenges()
    const interval = setInterval(refreshChallenges, REFRESH_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [auto, refreshChallenges])

  const addToQueue = (list) => {
    for (const c of list) {
      dismissedChallengeIdsRef.current.delete(c.id)
      processedIdsRef.current.add(c.id)
    }
    setQueue((prev) =>
      list.reduce((q, c) => [...q, buildQueueItemForChallenge(c.id, q, null, sourceCurrency, String(c.gameSlug || c.game?.slug || '').toLowerCase())], prev)
    )
  }

  const getPrizeUsd = useCallback((c, currentRates = rates) => {
    if (c.award == null) return 0
    const award = Number(c.award)
    if (!Number.isFinite(award) || award <= 0) return 0
    const currency = (c.currency || 'usd').toLowerCase()
    // USDC/USDT/USD are ~$1; do not require baseRates entry (Stake.com prizes are often USDC)
    const rate = getRateForCurrency(currentRates, currency)
    if (!rate) return 0
    return award * rate
  }, [rates])

  /** Anzeige Gewinn/Preis der Challenge: USD-Näherung + optional Betrag in Spiel-Währung */
  const formatChallengePrize = useCallback((c) => {
    if (c.award == null || !(Number(c.award) > 0)) return { main: '—', hint: null }
    const usd = getPrizeUsd(c)
    const cur = (c.currency || 'usd').toLowerCase()
    let native = null
    try {
      native = formatChallengeAmountWithSymbol(c.award, c.currency || 'usd')
    } catch {
      native = null
    }
    if (!(usd > 0)) {
      return { main: native || String(c.award), hint: null }
    }
    const main = formatUsd(usd)
    const hint = cur !== 'usd' && cur !== 'usdc' && cur !== 'usdt' ? native : null
    return { main, hint }
  }, [getPrizeUsd])

  const isEligible = useCallback((c) => {
    const minBet = c.minBetUsd || 0
    return !c.completedAt && c.active !== false && minBet >= minMinBet && minBet <= maxMinBet && getPrizeUsd(c) >= minPrizeUsd
  }, [minMinBet, maxMinBet, minPrizeUsd, getPrizeUsd])

  const activeRunList = useMemo(() => {
    return Object.entries(activeRuns).map(([id, run]) => ({ id, ...run }))
  }, [activeRuns])

  const runningCount = activeRunList.filter(r => r.status === 'running').length
  const runningCountByChallengeId = useMemo(() => {
    const map = {}
    for (const run of Object.values(activeRuns)) {
      if (!run?.challengeId || run?.status !== 'running') continue
      map[run.challengeId] = (map[run.challengeId] || 0) + 1
    }
    return map
  }, [activeRuns])
  const queueCountByChallengeId = useMemo(() => {
    const map = {}
    for (const item of queue) {
      const normalized = normalizeQueueItem(item)
      map[normalized.challengeId] = (map[normalized.challengeId] || 0) + 1
    }
    return map
  }, [queue])

  const hasAnythingToStop =
    runningCount > 0 || queue.length > 0 || auto

  const eligibleChallenges = useMemo(() => challenges.filter(isEligible), [challenges, isEligible])
  const nextForQueue = () =>
    pickForQueue({
      challenges: eligibleChallenges,
      queue: queue.map(normalizeQueueItem),
      runs: Object.values(activeRunsRef.current),
      processed: processedIdsRef.current,
      dismissed: dismissedChallengeIdsRef.current,
      source: sourceCurrency,
    })

  useEffect(() => {
    if (!auto || queue.length === 0 || runningCount >= maxParallelClamped) return
    const nextId = queue[0]
    setQueue(q => q.slice(1))
    startChallengeRun(nextId)
  }, [auto, queue, runningCount, maxParallelClamped])

  useEffect(() => {
    if (!auto) return
    const list = nextForQueue()
    if (list.length > 0) addToQueue(list)
  }, [auto, queue.length, runningCount, eligibleChallenges])

  const startChallengeRun = async (queueItemRaw) => {
    const qItem = normalizeQueueItem(queueItemRaw)
    const {
      runId,
      challengeId,
      currencySlotIndex,
      forcedTargetCurrency: forcedRaw,
      sourceCurrency: queuedSourceRaw,
    } = qItem
    const challenge = challenges.find((c) => c.id === challengeId)
    if (!challenge) {
      log('Eine Challenge aus der Warteschlange gibt es nicht mehr.', 'A queued challenge no longer exists.')
      return
    }

    const targetMRaw = Number(challenge.targetMultiplier)
    const beatLeader = challenge.beatLeader === true
    const targetOk = Number.isFinite(targetMRaw) && targetMRaw > 1
    const targetM = targetOk ? targetMRaw : 0
    const reachedTarget = (multi) => (beatLeader ? multi > targetM : multi >= targetM)

    const gSlug = challenge.gameSlug || challenge.game?.slug
    const gName = challenge.gameName || challenge.game?.name || gSlug
    let slot = (webSlotsRef.current || []).find((s) => s.slug === gSlug)
    const resolvedPid = resolveHunterProviderId(gSlug, challenge.game)
    if (!slot) {
      slot = {
        slug: gSlug,
        name: gName || gSlug,
        providerId: resolvedPid,
        ...(challenge.game?.id != null ? { stakeGameId: String(challenge.game.id) } : {}),
      }
    } else {
      if (String(slot.providerId || '').toLowerCase() === 'stakeengine' && resolvedPid !== 'stakeengine') {
        slot = { ...slot, providerId: resolvedPid }
      }
      if (!slot.stakeGameId && challenge.game?.id != null) {
        slot = { ...slot, stakeGameId: String(challenge.game.id) }
      }
    }

    const prizeParts = formatChallengePrize(challenge)
    let sCurr = String(queuedSourceRaw || sourceCurrency || DEFAULT_HUNTER_FILTERS.sourceCurrency).toLowerCase()
    // .com must never start sessions in GC/SC (stale queue / filters after site switch).
    if (!isEuGoldCoins && isEuGoldCoinCode(sCurr)) {
      const fallback = isEuGoldCoinCode(sourceCurrency)
        ? DEFAULT_HUNTER_FILTERS.sourceCurrency
        : String(sourceCurrency || DEFAULT_HUNTER_FILTERS.sourceCurrency).toLowerCase()
      sCurr = isEuGoldCoinCode(fallback) ? DEFAULT_HUNTER_FILTERS.sourceCurrency : fallback
    }
    let forced = (forcedRaw || '').trim().toLowerCase()
    if (!isEuGoldCoins && isEuGoldCoinCode(forced)) forced = ''
    // Eigene Referenz: „Entfernen“ und „Zurücksetzen“ nehmen den Eintrag aus der Liste, der Lauf muss trotzdem enden.
    const runner = { stop: false }
    runnersRef.current[runId] = runner
    runBestMultiSyncRef.current[runId] = 0
    const newRunCard = {
      challengeId,
      runId,
      currencySlotIndex,
      status: 'running',
      spins: 0,
      wagered: 0,
      /** Gleiche USD-Einsatz-Spur wie Session-KPI (kpi.wagered), nicht nachträglich minorToUsd(Summe Minor). */
      wageredUsd: 0,
      /** Kumuliertes Spin-Netto in USD: Σ(win − bet) = Σ(kpi.profit). */
      wonUsd: 0,
      balance: 0,
      currentBet: 0,
      slotName: slot.name,
      slotSlug: gSlug,
      providerId: slot.providerId || 'stakeEngine',
      bestMultiRun: 0,
      bestBetId: null,
      targetMultiplier: challenge.targetMultiplier,
      prizeDisplay: prizeParts.main,
      prizeHint: prizeParts.hint,
      startTime: Date.now(),
      forcedTargetCurrency: forced || null,
      runSourceCurrency: sCurr,
    }
    // Ref first + immediate flush — otherwise a dirty 400ms flush can overwrite React and drop this card.
    upsertActiveRunInRef(runId, newRunCard, { immediate: true })

    log(`${gName}: Start, Ziel ${beatLeader ? '>' : ''}${formatTarget(targetM)}${forced ? `, ${forced.toUpperCase()}` : ''}`, `${gName}: start, target ${beatLeader ? '>' : ''}${formatTarget(targetM)}${forced ? `, ${forced.toUpperCase()}` : ''}`)
    notifyChallengeStart(gName || gSlug, challenge.targetMultiplier)

    try {
      const provider = await getProvider(slot.providerId)
      if (!provider) throw new Error(`No provider found for ${slot.providerId}`)

      const sessionOpts = { gameName: gName, providerId: slot.providerId || resolvedPid }
      const startHunterSession = (source, target) =>
        provider.startSession(accessToken, slot.slug, source, target, sessionOpts)

      const providerId = slot.providerId || 'stakeEngine'
      let preferredTarget = (targetCurrency || DEFAULT_HUNTER_FILTERS.targetCurrency).toLowerCase()
      if (!isEuGoldCoins && isEuGoldCoinCode(preferredTarget)) {
        preferredTarget = DEFAULT_HUNTER_FILTERS.targetCurrency
      }
      const minBetUsd = challenge.minBetUsd
      const probeCacheKey = buildProbeCacheKey(providerId, slot.slug, sCurr, minBetUsd)
      const isStakeRgsRun = isStakeEngineProviderId(providerId)

      let stakeGameIdForFairness = String(slot?.stakeGameId || challenge?.game?.id || '').trim()
      if (!stakeGameIdForFairness) {
        const w = (webSlotsRef.current || []).find((s) => String(s.slug || '') === String(gSlug || ''))
        if (w?.stakeGameId) stakeGameIdForFairness = String(w.stakeGameId).trim()
      }

      const noteSessionFairnessId = (sess) => {
        if (sess?.stakeGameId) stakeGameIdForFairness = String(sess.stakeGameId).trim()
      }

      let session = null
      let tCurr = preferredTarget
      let rate
      let betAmount
      let stakeRgsSpinsSinceSeedReset = 0

      // Stake.eu GoldCoins only: source and target must be the same wallet (gold/sweeps).
      // Never gate on isEuGoldCoinCode(sCurr) alone — stale "sweeps" on .com must not take this path.
      if (isEuGoldCoins) {
        const coin = isEuGoldCoinCode(sCurr) ? sCurr : 'sweeps'
        tCurr = coin
        sCurr = coin
        rate = getRateForCurrency(rates, coin) || 1
        session = await startHunterSession(coin, coin)
        noteSessionFairnessId(session)
        const computed = computeBetFromMinBetAndSession(session, coin, rate, minBetUsd)
        betAmount = computed.betAmount
      } else if (forced) {
        const r = getRateForCurrency(rates, forced)
        if (!r) throw new Error(`No rate for ${forced.toUpperCase()}`)
        tCurr = forced
        rate = r
        session = await startHunterSession(sCurr, forced)
        noteSessionFairnessId(session)
        const computed = computeBetFromMinBetAndSession(session, forced, r, minBetUsd)
        betAmount = computed.betAmount
      } else if (autoOptimalTargetCurrency) {
        const allowed = getAllowedTargetCurrenciesForSlot(providerId)
        const probeAllowed = getProbeTargetCurrencies(allowed).filter((c) => {
          const cc = String(c).toLowerCase()
          return !AUTO_PROBE_EXCLUDED_CURRENCIES.has(cc)
        })
        /** Klassische Fiat nur (keine Stablecoins): USDC/USDT sind in currencyMeta als FIAT markiert, gehören aber nicht zur Fiat-Probe. */
        const allowedFiat = probeAllowed.filter((c) => isFiat(c) && !isStable(c))
        const probePool = allowedFiat.length > 0 ? allowedFiat : probeAllowed
        let probeRates = rates
        let ordered =
          probePool.length && minBetUsd != null
            ? sortTargetCandidatesForProbe(probePool, probeRates, minBetUsd, preferredTarget, sCurr)
            : []
        const cachedRanking = Array.isArray(challengeProbeRankingRef.current[probeCacheKey])
          ? challengeProbeRankingRef.current[probeCacheKey]
          : []
        const cachedOrder = cachedRanking
          .map((x) => String(x?.tCurr || '').toLowerCase())
          .filter((c) => c && ordered.includes(c))
        if (cachedOrder.length > 0) {
          const unseen = ordered.filter((c) => !cachedOrder.includes(c))
          ordered = [...cachedOrder, ...unseen]
        }

        // Fehlende FX-Rates: Kandidaten fallen in sortTargetCandidatesForProbe raus — Rates nachladen, bis alle Probe-Pool-Fiats Kurse haben (oder Refresh scheitert).
        if (ordered.length < probePool.length && probePool.length > 1) {
          try {
            log('Es fehlen Wechselkurse, sie werden neu geladen.', 'Exchange rates are missing, reloading them.')
            const freshRates = await fetchCurrencyRates(accessToken, { force: true })
            if (freshRates && typeof freshRates === 'object') {
              const mergedRates = { ...(probeRates || {}), ...freshRates }
              probeRates = mergedRates
              setRates((prev) => ({ ...(prev || {}), ...freshRates }))
              ordered =
                probePool.length && minBetUsd != null
                  ? sortTargetCandidatesForProbe(probePool, probeRates, minBetUsd, preferredTarget, sCurr)
                  : ordered
            }
          } catch (rateErr) {
            log(`Wechselkurse nicht geladen: ${String(rateErr?.message || rateErr)}`, `Exchange rates not loaded: ${String(rateErr?.message || rateErr)}`)
          }
        }

        if (currencySlotIndex === 0 && ordered.length > 0) {
          const probeLimit = ordered.length
          let bestProbe = null
          const measuredProbes = []

          for (let i = 0; i < probeLimit; i++) {
            if (i > 0) {
              await new Promise((res) => setTimeout(res, SESSION_PROBE_DELAY_MS))
            }
            if (runner.stop) break
            const cand = ordered[i]
            const r = getRateForCurrency(probeRates, cand)
            if (!r) continue
            try {
              log(`${gName}: prüfe ${cand.toUpperCase()} (${i + 1} von ${probeLimit})`, `${gName}: checking ${cand.toUpperCase()} (${i + 1} of ${probeLimit})`)
              const sess = await startHunterSession(sCurr, cand)
              const { betAmount: ba, usdAt } = computeBetFromMinBetAndSession(sess, cand, r, minBetUsd)
              measuredProbes.push({ tCurr: cand, usdAt })
              if (!bestProbe || usdAt < bestProbe.usdAt - 1e-9) {
                bestProbe = { session: sess, tCurr: cand, rate: r, betAmount: ba, usdAt }
              }
            } catch (e) {
              log(`${gName}: ${cand.toUpperCase()} geht nicht: ${e?.message || e}`, `${gName}: ${cand.toUpperCase()} does not work: ${e?.message || e}`)
            }
          }

          if (bestProbe) {
            if (measuredProbes.length > 0) {
              const dedup = new Map()
              for (const p of measuredProbes) {
                const k = String(p.tCurr || '').toLowerCase()
                if (!k) continue
                const ex = dedup.get(k)
                if (!ex || p.usdAt < ex.usdAt) dedup.set(k, { tCurr: k, usdAt: p.usdAt })
              }
              challengeProbeRankingRef.current[probeCacheKey] = Array.from(dedup.values()).sort(
                (a, b) => a.usdAt - b.usdAt
              )
              persistProbeRankingMap(challengeProbeRankingRef.current)
            }
            tCurr = bestProbe.tCurr
            rate = bestProbe.rate
            log(`${gName}: ${tCurr.toUpperCase()} ist am günstigsten, ${formatUsd(bestProbe.usdAt)} je Spin`, `${gName}: ${tCurr.toUpperCase()} is the cheapest, ${formatUsd(bestProbe.usdAt)} per spin`)
            if (probeLimit > 1) {
            }
            /**
             * Wichtig: Jede Probe ruft startSession auf — beim Anbieter (z. B. Hacksaw) ist oft nur die
             * *letzte* Session aktiv. Die NGN-Session aus einer frühen Probe ist nach weiteren Proben ungültig
             * → vor Spins einmal frisch für die gewählte Zielwährung öffnen.
             */
            if (probeLimit > 1) {
              await new Promise((res) => setTimeout(res, SESSION_PROBE_DELAY_MS))
              session = await startHunterSession(sCurr, tCurr)
              noteSessionFairnessId(session)
              const recomputed = computeBetFromMinBetAndSession(session, tCurr, rate, minBetUsd)
              betAmount = recomputed.betAmount
            } else {
              session = bestProbe.session
              noteSessionFairnessId(session)
              betAmount = bestProbe.betAmount
            }
          }
        } else if (currencySlotIndex > 0 && ordered.length > 0) {
          let measured = Array.isArray(challengeProbeRankingRef.current[probeCacheKey])
            ? challengeProbeRankingRef.current[probeCacheKey].map((x) => x.tCurr).filter(Boolean)
            : []
          if (measured.length === 0) {
            const measuredProbes = []
            for (let i = 0; i < ordered.length; i++) {
              if (i > 0) await new Promise((res) => setTimeout(res, SESSION_PROBE_DELAY_MS))
              if (runner.stop) break
              const candProbe = ordered[i]
              const rProbe = getRateForCurrency(probeRates, candProbe)
              if (!rProbe) continue
              try {
                log(`${gName}: prüfe ${candProbe.toUpperCase()} (${i + 1} von ${ordered.length})`, `${gName}: checking ${candProbe.toUpperCase()} (${i + 1} of ${ordered.length})`)
                const sessProbe = await startHunterSession(sCurr, candProbe)
                const { usdAt } = computeBetFromMinBetAndSession(sessProbe, candProbe, rProbe, minBetUsd)
                measuredProbes.push({ tCurr: candProbe, usdAt })
              } catch (probeErr) {
                log(`${gName}: ${candProbe.toUpperCase()} geht nicht: ${probeErr?.message || probeErr}`, `${gName}: ${candProbe.toUpperCase()} does not work: ${probeErr?.message || probeErr}`)
              }
            }
            if (measuredProbes.length > 0) {
              const dedup = new Map()
              for (const p of measuredProbes) {
                const k = String(p.tCurr || '').toLowerCase()
                if (!k) continue
                const ex = dedup.get(k)
                if (!ex || p.usdAt < ex.usdAt) dedup.set(k, { tCurr: k, usdAt: p.usdAt })
              }
              challengeProbeRankingRef.current[probeCacheKey] = Array.from(dedup.values()).sort(
                (a, b) => a.usdAt - b.usdAt
              )
              persistProbeRankingMap(challengeProbeRankingRef.current)
              measured = challengeProbeRankingRef.current[probeCacheKey].map((x) => x.tCurr).filter(Boolean)
            }
          }
          const ranked = measured.length > 0 ? measured : ordered
          const idx = Math.min(currencySlotIndex, ranked.length - 1)
          const cand = ranked[idx]
          const r = getRateForCurrency(probeRates, cand)
          if (!r) {
            log(`${gName}: kein Kurs für ${String(cand).toUpperCase()}, weiter mit ${preferredTarget.toUpperCase()}`, `${gName}: no rate for ${String(cand).toUpperCase()}, continuing with ${preferredTarget.toUpperCase()}`)
          } else {
            try {
              if (idx !== currencySlotIndex) {
              } else {
              }
              await new Promise((res) => setTimeout(res, SESSION_PROBE_DELAY_MS))
              const sess = await startHunterSession(sCurr, cand)
              const { betAmount: ba } = computeBetFromMinBetAndSession(sess, cand, r, minBetUsd)
              session = sess
              noteSessionFairnessId(session)
              tCurr = cand
              rate = r
              betAmount = ba
            } catch (e) {
              log(`${gName}: ${cand.toUpperCase()} geht nicht: ${e?.message || e}`, `${gName}: ${cand.toUpperCase()} does not work: ${e?.message || e}`)
              throw e
            }
          }
        } else if (currencySlotIndex > 0 && ordered.length === 0) {
        }
      }

      if (!session) {
        const allowedTargets = getAllowedTargetCurrenciesForSlot(providerId)
        let targetForStart = preferredTarget
        if (!allowedTargets.includes(targetForStart)) {
          const pick =
            ['usd', 'eur', 'usdc'].find((c) => allowedTargets.includes(c)) || allowedTargets[0] || 'eur'
          log(`${gName}: ${preferredTarget.toUpperCase()} gibt es bei diesem Anbieter nicht, weiter mit ${pick.toUpperCase()}`, `${gName}: this provider has no ${preferredTarget.toUpperCase()}, continuing with ${pick.toUpperCase()}`)
          targetForStart = pick
        }
        tCurr = targetForStart
        session = await startHunterSession(sCurr, tCurr)
        noteSessionFairnessId(session)
        rate = getRateForCurrency(rates, tCurr)
        if (!rate) throw new Error(`No rate for ${tCurr.toUpperCase()}`)
        const computed = computeBetFromMinBetAndSession(session, tCurr, rate, minBetUsd)
        betAmount = computed.betAmount
      }

      const betUsd = rate && betAmount != null ? toUnits(betAmount, tCurr) * rate : null
      log(`${gName}: Einsatz ${formatAmount(betAmount, tCurr)} ${tCurr.toUpperCase()}${betUsd != null ? ` (${formatUsd(betUsd)})` : ''}, verlangt sind ${formatUsd(Number(minBetUsd) || 0)}`, `${gName}: stake ${formatAmount(betAmount, tCurr)} ${tCurr.toUpperCase()}${betUsd != null ? ` (${formatUsd(betUsd)})` : ''}, required ${formatUsd(Number(minBetUsd) || 0)}`)
      patchActiveRunInRef(runId, { currentBet: betAmount, runCurrency: tCurr })
      scheduleActiveRunsUiFlush({ immediate: true })

      let stopReason = null
      let targetHit = false
      /** Nach erstem Ziel-Treffer: 1 = noch ein `placeBet` (RGS/Challenge „abschließen“), 0 = Run beenden. */
      let finalizeSpinsRemaining = 0
      let challengeHitPersisted = false
      let pragmaticRecoveryAttempts = 0
      let sessionTimeoutRecoveryAttempts = 0
      let spinErrorsInRow = 0
      while (!runner.stop) {
        if (targetHit && finalizeSpinsRemaining === 0) {
          break
        }
        let targetDetectedThisLoop = false
        /** houseBets zeigt Ziel schon vor diesem `placeBet` — der laufende Spin ist der Abschluss, Zähler noch in derselben Runde runter. */
        let houseBetFirstTargetSignal = false
        const net = totalStatsRef.current.profit
        const limit = reachedLimit(net, settingsRef.current)
        if (limit) {
          log(...(limit === 'stop_loss'
              ? [`Verlustgrenze erreicht (${formatNet(net)}), alles gestoppt`, `Loss limit reached (${formatNet(net)}), everything stopped`]
              : [`Gewinnziel erreicht (${formatNet(net)}), alles gestoppt`, `Profit target reached (${formatNet(net)}), everything stopped`]))
          stopEverything()
          stopReason = limit
          break
        }

        if (targetOk) {
          const ar = activeRunsRef.current[runId]
          const syncB = Number(runBestMultiSyncRef.current[runId]) || 0
          const stB = Number(ar?.bestMultiRun) || 0
          const best = Math.max(syncB, stB)
          if (reachedTarget(best)) {
            if (!targetHit) {
              targetHit = true
              finalizeSpinsRemaining = 1
              houseBetFirstTargetSignal = true
              log(`${gName || gSlug}: Ziel erreicht mit ${formatTimes(best)}, noch ein Abschluss-Spin`, `${gName || gSlug}: target hit with ${formatTimes(best)}, one more closing spin`)
              bumpSessionBestMulti(gSlug, best, gName)
              if (!challengeHitPersisted) {
                persistChallengeHitRecord({
                  challengeId,
                  roundId: null,
                  slotSlug: gSlug,
                  slotName: gName,
                  targetMultiplier: targetM,
                  hitMulti: best,
                  currency: tCurr,
                })
                challengeHitPersisted = true
              }
            }
          }
        }

        try {
          trimPendingQueues(pendingHouseBetMatchRef.current, 80)

          const providerKey = String(providerId || '').toLowerCase()
          const isHacksawFamily =
            providerKey.includes('hacksaw') ||
            providerKey.includes('backseat') ||
            providerKey.includes('bullshark')
          if (isHacksawFamily && typeof provider.sendKeepAlive === 'function') {
            try {
              await provider.sendKeepAlive(session)
            } catch {
              /* ignore */
            }
          }

          const placeBetOpts = {
            slotSlug: gSlug,
            playThroughBonus: isHacksawFamily,
            gambleOnBonus: false,
          }
          await waitCasinoAccountPace()
          // Gestoppt, während dieser Lauf auf seinen Platz gewartet hat: keinen Spin mehr setzen.
          if (runner.stop) break
          const result = await provider.placeBet(
            session,
            betAmount,
            false,
            false,
            placeBetOpts
          )
          const { data, nextSeq, session: updatedSession } = result || {}
          session = updatedSession ? updatedSession : session ? { ...session, seq: nextSeq } : session
          sessionTimeoutRecoveryAttempts = 0
          spinErrorsInRow = 0

          let parsed = data ? parseBetResponse(data, betAmount) : { winAmount: 0, balance: null }
          const winMinorSe = data?._stakeEngine?.winMinor
          if (winMinorSe !== undefined && winMinorSe !== null) {
            const w = Number(winMinorSe)
            if (Number.isFinite(w)) {
              parsed = {
                ...parsed,
                winAmount: w,
                multiplier: betAmount > 0 ? w / betAmount : parsed.multiplier,
              }
            }
          }
          // Nie aus dem Guthaben ableiten: Gewinne aus parallel laufenden Slots würden hier als Treffer zählen.
          const win = parsed.winAmount || 0
          const rawRound = data?._stakeEngine?.raw?.round
          const payoutMultRaw = Number(rawRound?.payoutMultiplier ?? rawRound?.payout_multiplier ?? 0)
          const betN = Number(betAmount) || 0
          const impliedMulti = betN > 0 && (parsed.winAmount || 0) > 0 ? parsed.winAmount / betN : 0
          const rawSafeMulti =
            impliedMulti > 0
              ? impliedMulti
              : effectiveSpinMultiplierFromParsed(payoutMultRaw, parsed)
          const safeMulti = normalizeHunterMultiByProvider(rawSafeMulti, providerId)
          const multiForStop = (() => {
            let m = Number(safeMulti) || 0
            if (betN > 0 && win > 0) m = Math.max(m, win / betN)
            if (Number.isFinite(payoutMultRaw) && payoutMultRaw > 0) {
              const isStakeRgs = isStakeEngineProviderId(providerId)
              const norm = isStakeRgs
                ? resolveStakeEnginePayoutMultiplier(payoutMultRaw)
                : normalizeHunterMultiByProvider(payoutMultRaw, providerId)
              if (norm > 0) m = Math.max(m, norm)
            }
            const pm = Number(parsed?.multiplier)
            if (Number.isFinite(pm) && pm > 0) {
              m = Math.max(m, normalizeHunterMultiByProvider(pm, providerId))
            }
            return m
          })()

          // Session highs immediately (not after 5s houseBets defer) — resource mode clears those timers on stop.
          if (multiForStop > 0) {
            bumpSessionBestMulti(gSlug, multiForStop, gName)
          }

          const hubListCc = (parsed.currencyCode || tCurr || 'usd').toUpperCase()
          const hubListBet = betAmount
          // KPI-Cash-Multi: disambiguierte RGS-Effective bevorzugen (nicht max(Display, Raw)).
          const cashMultiForStats = (() => {
            const seEff = Number(data?._stakeEngine?.payoutMultiplierEffective)
            if (Number.isFinite(seEff) && seEff > 0) return seEff
            if (betN > 0 && win > 0) return win / betN
            return multiForStop
          })()
          const winForStats = resolveHunterWinForStats(betAmount, win, cashMultiForStats)
          const hubListWinDb = winForStats
          // Bei 1 Cent Einsatz sind 2,3× auf ganze Cent gerundet nur 2×: fürs Ergebnis zählt der genaue Gewinn.
          const exactWin = betN * cashMultiForStats
          const winForNet = Math.abs(exactWin - winForStats) < 1 ? exactWin : winForStats

          const spinSeq =
            (hunterSpinSeqByRunRef.current[runId] = (hunterSpinSeqByRunRef.current[runId] || 0) + 1)
          const roundIdForDedup =
            parsed?.roundId != null
              ? String(parsed.roundId)
              : rawRound?.betID != null
                ? String(rawRound.betID)
                : rawRound?.roundId != null
                  ? String(rawRound.roundId)
                  : rawRound?.id != null
                    ? String(rawRound.id)
                    : rawRound?.betId != null
                      ? String(rawRound.betId)
                      : null
          const runSeenRounds = (seenRoundKeysByRunRef.current[runId] ||= new Set())
          const dedupKey = roundIdForDedup ? `round:${roundIdForDedup}` : `spin:${spinSeq}`
          if (runSeenRounds.has(dedupKey)) {
            await new Promise((r) => setTimeout(r, HUNTER_SPIN_DELAY_MS))
            continue
          }
          runSeenRounds.add(dedupKey)
          const seenOrder = (seenRoundOrderByRunRef.current[runId] ||= [])
          seenOrder.push(dedupKey)
          while (seenOrder.length > HUNTER_SEEN_ROUND_DEDUP_MAX) {
            const oldK = seenOrder.shift()
            if (oldK != null) runSeenRounds.delete(oldK)
          }

          const kpi = hunterSpinKpiUsdDeltas(betAmount, winForNet, tCurr, {
            // Kurs dieses Laufs: fehlte er beim Start in der Liste, zählte der Spin sonst nicht für das Verlustlimit.
            ...(ratesRef.current || rates),
            [String(tCurr).toLowerCase()]: rate,
          })
          if (kpi) {
            const ts = totalSessionStatsRef.current
            totalSessionStatsRef.current = {
              wagered: ts.wagered + kpi.wagered,
              payout: ts.payout + kpi.payout,
              profit: ts.profit + kpi.profit,
            }
            totalStatsRef.current = totalSessionStatsRef.current
            sessionStatsUiDirtyRef.current = true
            scheduleActiveRunsUiFlush()
            if (sessionSpinStartMsRef.current == null) {
              sessionSpinStartMsRef.current = Date.now()
            }
            sessionNetTotalSpinsRef.current += 1
            if (ENABLE_SESSION_NET_CHART && !isChallengeHubResourceMode()) {
              sessionNetBufferRef.current.push(totalSessionStatsRef.current.profit)
              scheduleSessionNetChartFlush()
            }
          }

          // houseBets-Matching: Pending mit HTTP-Multi; UI-Best-Multi erst nach houseBets (oder Fallback).
          const matchEntry = {
            runId,
            challengeId,
            slug: normalizeBetSlugForHouseMatch(gSlug),
            storageSlug: gSlug,
            providerBetId: pickNumericCasinoBetId(
              rawRound?.betId,
              rawRound?.betID,
              rawRound?.id,
              data?.round?.betId,
              parsed?.roundId
            ),
            currency: String(tCurr).toLowerCase(),
            betAmountMajor: toUnits(betAmount, tCurr),
            betAmountMinor: Number(betAmount) || 0,
            rate,
            at: Date.now(),
            multi: multiForStop,
            spinSeq,
            feedEntryId: `${runId}:${spinSeq}`,
            /** Schon gezählter Gewinn; Stakes Abrechnung trägt nur nach, was hier fehlt. */
            bookedWinMinor: winForNet,
          }
          {
            const pmap = pendingHouseBetMatchRef.current
            const rid = String(matchEntry.runId || '')
            if (!pmap[rid]) pmap[rid] = []
            pmap[rid].push(matchEntry)
          }
          flushHouseBetRetryBufferForSlug(
            houseBetRetryBufferRef,
            houseBetEventQueueRef,
            normalizeBetSlugForHouseMatch(gSlug),
            scheduleHouseBetWorkerRef.current
          )
          const httpBetId = pickNumericCasinoBetId(
            rawRound?.betId,
            rawRound?.betID,
            rawRound?.id,
            data?.round?.betId,
            parsed?.roundId
          )
          if (httpBetId && !isStakeRgsInternalBetId(httpBetId)) {
            betShareIdRegistry.register({
              providerBetId: httpBetId,
              feedEntryId: matchEntry.feedEntryId,
              runId: matchEntry.runId,
            })
          }

          {
            const dk = `${runId}:${spinSeq}`
            const prevTid = houseBetDeferredUiTimersRef.current.get(dk)
            if (prevTid != null) clearTimeout(prevTid)
            const tid = setTimeout(() => {
              houseBetDeferredUiTimersRef.current.delete(dk)
              setBestMultiBySlotRef.current((prev) => {
                const cur = prev[gSlug] ?? 0
                if (multiForStop <= cur) return prev
                const nmap = { ...prev, [gSlug]: multiForStop }
                persistBestMultiMap(nmap)
                return nmap
              })
              bumpSessionBestMulti(gSlug, multiForStop, gName)
              patchActiveRunInRef(runId, {
                bestMultiRun: Math.max(
                  activeRunsRef.current?.[runId]?.bestMultiRun ?? 0,
                  multiForStop
                ),
              })
              scheduleActiveRunsUiFlush()
              const prevS = runBestMultiSyncRef.current[runId] ?? 0
              runBestMultiSyncRef.current[runId] = Math.max(Number(prevS) || 0, multiForStop)
              try {
                if (!isChallengeHubResourceMode()) {
                  const curFeed = getChallengeHubRecentBets()
                  const curRow = curFeed.find((x) => String(x?.id ?? '') === dk)
                  if (curRow && curRow.hubSettlement === 'pending') {
                    const deferredWin =
                      winForStats > 0
                        ? winForStats
                        : Math.max(0, Math.round(Number(hubListBet) * Number(multiForStop)))
                    publishChallengeHubBet({
                      id: dk,
                      slotSlug: gSlug,
                      slotName: gName,
                      betAmount: hubListBet,
                      winAmount: deferredWin,
                      multiplier: multiForStop,
                      currencyCode: hubListCc,
                      hubSettlement: 'settled',
                      settlementSource: 'http_deferred',
                      sourceTag: `casino:${gSlug}`,
                    })
                  }
                }
              } catch (_) {}
            }, HOUSEBET_DEFERRED_UI_MULTI_MS)
            houseBetDeferredUiTimersRef.current.set(dk, tid)
          }

          // RoundId für "Beste Multi" Kopieren (nicht nur wenn Ziel erreicht ist)
          const resolvedRoundId = roundIdForDedup
          const mappedShareId =
            matchEntry.providerBetId &&
            betShareIdRegistry.getShareId(matchEntry.providerBetId)
          const provisionalRunBetId =
            mappedShareId ||
            formatStakeShareBetId(matchEntry.providerBetId || resolvedRoundId || null)
          const provisionalPersistable =
            provisionalRunBetId && isPersistableStakeHouseBetShareId(provisionalRunBetId)
              ? provisionalRunBetId
              : null

          if (winForStats > 0) {
            void saveFirstSlotWinIfNeeded({
              slotSlug: gSlug,
              slotName: gName,
              providerId: slot.providerId,
              providerGroupSlug: challenge.providerGroupSlug ?? extractProviderGroupSlug(challenge.game),
              betAmountMinor: betAmount,
              winAmountMinor: winForStats,
              currency: tCurr,
              multiplier: safeMulti,
              roundId: resolvedRoundId,
              shareBetId: null,
              betAmountApiRaw: data?._stakeEngine?.betAmountApiRaw ?? null,
              payoutApiRaw: data?._stakeEngine?.payoutApiRaw ?? null,
              payoutFromMultiplierApiRaw: data?._stakeEngine?.payoutFromMultiplierApiRaw ?? null,
            })
          }

          {
            const prevRun = activeRunsRef.current?.[runId]
            if (prevRun) {
              const prevRunMax = Number(prevRun.bestMultiRun) || 0
              const isNewRunRecord = multiForStop > prevRunMax + 0.01
              let nextBestBetId = prevRun.bestBetId ?? null
              if (provisionalPersistable && isNewRunRecord) {
                nextBestBetId = provisionalPersistable
              } else if (provisionalPersistable && !nextBestBetId) {
                nextBestBetId = provisionalPersistable
              }
              if (
                provisionalPersistable &&
                shouldPersistOverallBetId(matchEntry.slug, gSlug, multiForStop, bestMultiBySlotRef.current)
              ) {
                try {
                  const bidMap = loadBestBetIdMap()
                  persistBestBetIdMap({ ...bidMap, [gSlug]: provisionalPersistable })
                } catch (_) {}
              }
              patchActiveRunInRef(runId, {
                spins: (prevRun.spins || 0) + 1,
                wagered: (prevRun.wagered || 0) + betAmount,
                wageredUsd: (prevRun.wageredUsd ?? 0) + (kpi?.wagered ?? 0),
                wonUsd: (prevRun.wonUsd ?? 0) + (kpi?.profit ?? 0),
                balance: parsed.balance,
                bestMultiRun: prevRun.bestMultiRun ?? 0,
                /** Nur für die Anzeige: bestMultiRun wartet auf die Bestätigung von Stake. */
                topMulti: Math.max(prevRun.topMulti || 0, multiForStop),
                bestBetId: nextBestBetId,
              })
              scheduleActiveRunsUiFlush()
            }
          }

          queueHunterBetHistory(
            gSlug,
            {
              betAmount: hubListBet,
              winAmount: hubListWinDb,
              isBonus: false,
              balance: parsed.balance,
              currencyCode: hubListCc,
              roundId: resolvedRoundId ?? undefined,
            },
            gName
          )
          if (!isChallengeHubResourceMode()) {
            const pendingFeedId = `${runId}:${spinSeq}`
            publishChallengeHubBet({
              id: pendingFeedId,
              slotSlug: gSlug,
              slotName: gName,
              betAmount: hubListBet,
              winAmount: 0,
              currencyCode: hubListCc,
              roundId: resolvedRoundId ?? null,
              sourceTag: `casino:${gSlug}`,
              hubSettlement: 'pending',
            })
          }

          const multi = multiForStop
          if (targetOk && reachedTarget(multi)) {
            if (!targetHit) {
              targetHit = true
              finalizeSpinsRemaining = 1
              targetDetectedThisLoop = true
              log(`${gName || gSlug}: Ziel erreicht mit ${formatTimes(multi)}, noch ein Abschluss-Spin`, `${gName || gSlug}: target hit with ${formatTimes(multi)}, one more closing spin`)
              bumpSessionBestMulti(gSlug, multi, gName)
            }
            const rawR = data?._stakeEngine?.raw?.round
            const roundId =
              parsed.roundId != null
                ? String(parsed.roundId)
                : rawR?.roundId != null
                  ? String(rawR.roundId)
                  : rawR?.id != null
                    ? String(rawR.id)
                    : rawR?.betId != null
                      ? String(rawR.betId)
                      : null
            if (!challengeHitPersisted) {
              persistChallengeHitRecord({
                challengeId,
                roundId,
                slotSlug: gSlug,
                slotName: gName,
                targetMultiplier: targetM,
                hitMulti: multi,
                currency: tCurr,
              })
              challengeHitPersisted = true
            }
          }

          const seedEveryNow = isStakeRgsRun ? settingsRef.current.seedEvery : 0
          if (seedEveryNow > 0) {
            stakeRgsSpinsSinceSeedReset += 1
            if (stakeRgsSpinsSinceSeedReset >= seedEveryNow) {
              const rawRoundForFairness = data?._stakeEngine?.raw?.round
              const seedResetDeferred =
                isStakeRgsRun && skipStakeEngineEndRoundAfterSuccessfulPlay(rawRoundForFairness)
              if (seedResetDeferred) {
                stakeRgsSpinsSinceSeedReset -= 1
                log(`${gName || gSlug}: Seed-Wechsel wartet, bis der Bonus gespielt ist`, `${gName || gSlug}: seed change waits until the bonus is played`)
              } else {
                const seedSwitchErrText = (err) => {
                  if (err == null) return 'unbekannt'
                  if (typeof err === 'string') return err
                  if (typeof err === 'number' || typeof err === 'boolean') return String(err)
                  if (err instanceof Error) return err.message || String(err)
                  const m = err?.message
                  if (m != null) return String(m)
                  try {
                    return JSON.stringify(err)
                  } catch {
                    return String(err)
                  }
                }
                let seedSwitchOk = false
                let lastSeedSwitchErr = ''
                for (let seedAttempt = 0; seedAttempt < STAKE_RGS_SEED_RESET_SWITCH_ATTEMPTS; seedAttempt++) {
                  try {
                    if (seedAttempt === 0) {
                      await new Promise((r) => setTimeout(r, STAKE_RGS_FAIRNESS_AFTER_SPIN_MS))
                    } else {
                      const backoffMs = SESSION_PROBE_DELAY_MS * seedAttempt + STAKE_RGS_FAIRNESS_AFTER_SPIN_MS
                      await new Promise((r) => setTimeout(r, backoffMs))
                    }
                    if (!stakeGameIdForFairness) {
                      throw new Error(
                        'No Stake game UUID (gameId) — refresh slots, or the challenge must provide game.id.'
                      )
                    }
                    let fairnessReferer
                    let fairnessLanguage
                    try {
                      const st = await window.electronAPI?.getStakeSessionStatus?.()
                      const origin = st?.origin
                      const locale =
                        typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en'
                      const langPart = String(locale).trim().toLowerCase().split('-')[0]
                      fairnessLanguage = /^[a-z]{2}$/.test(langPart) ? langPart : 'en'
                      if (origin && String(gSlug || '').trim()) {
                        fairnessReferer = buildStakeCasinoFairnessReferer(
                          origin,
                          locale,
                          gSlug,
                          stakeGameIdForFairness
                        )
                      }
                    } catch (_) {}
                    const rotated = await rotateStakeRgsGameSeed(stakeGameIdForFairness, undefined, {
                      referer: fairnessReferer,
                      language: fairnessLanguage,
                    })
                    if (!rotated?.ok) {
                      const rotMsg = seedSwitchErrText(rotated?.error)
                      throw new Error(rotMsg || 'rotateSeed without activeSeed')
                    }
                    const freshRate = getRateForCurrency(ratesRef.current || rates || {}, tCurr) || rate
                    if (!freshRate) throw new Error(`No rate for ${String(tCurr).toUpperCase()}`)
                    rate = freshRate
                    await new Promise((r) => setTimeout(r, SESSION_PROBE_DELAY_MS))
                    session = await startHunterSession(sCurr, tCurr)
                    noteSessionFairnessId(session)
                    const computed = computeBetFromMinBetAndSession(session, tCurr, rate, minBetUsd)
                    betAmount = computed.betAmount
                    patchActiveRunInRef(runId, { currentBet: betAmount, runCurrency: tCurr })
                    scheduleActiveRunsUiFlush({ immediate: true })
                    log(`${gName || gSlug}: neuer Seed, Einsatz ${formatAmount(betAmount, tCurr)} ${String(tCurr).toUpperCase()}`, `${gName || gSlug}: new seed, stake ${formatAmount(betAmount, tCurr)} ${String(tCurr).toUpperCase()}`)
                    seedSwitchOk = true
                    break
                  } catch (seedErr) {
                    lastSeedSwitchErr = seedSwitchErrText(seedErr)
                    log(`${gName || gSlug}: Seed-Wechsel, Versuch ${seedAttempt + 1} von ${STAKE_RGS_SEED_RESET_SWITCH_ATTEMPTS} ging schief: ${lastSeedSwitchErr}`, `${gName || gSlug}: seed change, attempt ${seedAttempt + 1} of ${STAKE_RGS_SEED_RESET_SWITCH_ATTEMPTS} failed: ${lastSeedSwitchErr}`)
                  }
                }
                if (!seedSwitchOk) {
                  log(`${gName || gSlug}: Seed nicht gewechselt, es geht mit dem alten weiter`, `${gName || gSlug}: seed not changed, continuing with the old one`)
                }
                stakeRgsSpinsSinceSeedReset = 0
              }
            }
          }

          if (targetHit && finalizeSpinsRemaining > 0) {
            if (houseBetFirstTargetSignal || !targetDetectedThisLoop) {
              finalizeSpinsRemaining -= 1
              if (finalizeSpinsRemaining === 0) {
              }
            }
          }

          await new Promise((r) => setTimeout(r, HUNTER_SPIN_DELAY_MS))

        } catch (e) {
          const msg = String(e?.message || '')
          log(`${gName || gSlug}: Fehler beim Spin: ${msg}`, `${gName || gSlug}: spin error: ${msg}`)
          spinErrorsInRow += 1
          if (spinErrorsInRow >= HUNTER_MAX_SPIN_ERRORS) {
            log(`${gName || gSlug}: ${spinErrorsInRow} Fehler hintereinander, Lauf beendet`, `${gName || gSlug}: ${spinErrorsInRow} errors in a row, run ended`)
            stopReason = 'failed'
            break
          }
          const msgLower = msg.toLowerCase()
          const insufficientFundsMsg =
            e?.insufficientBalance ||
            msg.includes('ERR_IPB') ||
            msgLower.includes('balance is less than bet') ||
            msgLower.includes('insufficient balance (truelab') ||
            /\bcode\s*[=:]?\s*10\b/.test(msgLower) ||
            (msgLower.includes('unable to create bet') && msgLower.includes('balance'))
          if (insufficientFundsMsg) {
            log('Guthaben reicht nicht, alles gestoppt', 'Balance too low, everything stopped')
            stopEverything()
            stopReason = 'insufficient_balance'
            break
          }
          const providerKeyErr = String(providerId || '').toLowerCase()
          const isHacksawFamilyErr =
            providerKeyErr.includes('hacksaw') ||
            providerKeyErr.includes('backseat') ||
            providerKeyErr.includes('bullshark')
          const isSessionTimeout =
            e?.sessionClosed === true ||
            msgLower.includes('session abgelaufen') ||
            msgLower.includes('session expired') ||
            msgLower.includes('session timeout') ||
            msgLower.includes('err_is') ||
            msgLower.includes('invalid session') ||
            msgLower.includes('invalid seq') ||
            (isHacksawFamilyErr && msgLower.includes('timeout')) ||
            (msgLower.includes('timeout') && (msgLower.includes('session') || msgLower.includes('rgs')))
          if (isSessionTimeout && sessionTimeoutRecoveryAttempts < SESSION_TIMEOUT_RECOVERY_MAX) {
            sessionTimeoutRecoveryAttempts += 1
            log(`${gName || gSlug}: Verbindung abgelaufen, neuer Aufbau ${sessionTimeoutRecoveryAttempts} von ${SESSION_TIMEOUT_RECOVERY_MAX}`, `${gName || gSlug}: session expired, reconnect ${sessionTimeoutRecoveryAttempts} of ${SESSION_TIMEOUT_RECOVERY_MAX}`)
            await new Promise((r) => setTimeout(r, SESSION_TIMEOUT_RECOVERY_DELAY_MS))
            try {
              const freshRate = getRateForCurrency(rates, tCurr) || rate
              if (!freshRate) {
                log(`${gName || gSlug}: kein Kurs für ${String(tCurr).toUpperCase()}`, `${gName || gSlug}: no rate for ${String(tCurr).toUpperCase()}`)
              } else {
                rate = freshRate
                session = await startHunterSession(sCurr, tCurr)
                noteSessionFairnessId(session)
                const computed = computeBetFromMinBetAndSession(session, tCurr, rate, minBetUsd)
                betAmount = computed.betAmount
                patchActiveRunInRef(runId, { currentBet: betAmount, runCurrency: tCurr })
                scheduleActiveRunsUiFlush({ immediate: true })
                log(`${gName || gSlug}: geht weiter mit ${formatUsd(computed.usdAt)} je Spin`, `${gName || gSlug}: continues with ${formatUsd(computed.usdAt)} per spin`)
                await new Promise((r) => setTimeout(r, SESSION_PROBE_DELAY_MS))
                continue
              }
            } catch (recoveryErr) {
              log(`${gName || gSlug}: neuer Aufbau ging schief: ${String(recoveryErr?.message || recoveryErr)}`, `${gName || gSlug}: reconnect failed: ${String(recoveryErr?.message || recoveryErr)}`)
            }
          }
          const providerKey = String(providerId || '').toLowerCase()
          const isPragmaticFamily =
            providerKey === 'pragmatic' ||
            providerKey === 'fat-panda' ||
            providerKey === 'sexy-rabbit' ||
            providerKey === 'sexyrabbit' ||
            providerKey === 'videoslots'
          const isSystemError =
            msgLower.includes('systemfehler') ||
            msgLower.includes('systemerror') ||
            msgLower.includes('spiel-server')
          if (isPragmaticFamily && isSystemError && pragmaticRecoveryAttempts < 2) {
            pragmaticRecoveryAttempts += 1
            try {
              log(`${gName || gSlug}: Serverfehler, Slot wird neu geöffnet`, `${gName || gSlug}: server error, reopening the slot`)
              session = await startHunterSession(sCurr, tCurr)
              noteSessionFairnessId(session)
              const computed = computeBetFromMinBetAndSession(session, tCurr, rate, minBetUsd)
              betAmount = computed.betAmount
              patchActiveRunInRef(runId, { currentBet: betAmount, runCurrency: tCurr })
              scheduleActiveRunsUiFlush({ immediate: true })
              await new Promise((r) => setTimeout(r, 350))
              continue
            } catch (recoveryErr) {
              log(`${gName || gSlug}: neuer Aufbau ging schief: ${String(recoveryErr?.message || recoveryErr)}`, `${gName || gSlug}: reconnect failed: ${String(recoveryErr?.message || recoveryErr)}`)
            }
          }
          await new Promise((r) => setTimeout(r, hunterErrorRetryMs(spinErrorsInRow)))
        }
      }
      
      log(`${gName || gSlug}: Lauf beendet`, `${gName || gSlug}: run ended`)
      if (runner.reason === 'claimed') {
        stopReason = 'claimed'
      }
      const status =
        challenge.completedAt || stopReason === 'claimed'
          ? 'completed'
          : targetHit
            ? 'target_hit'
            : stopReason || 'stopped'
      {
        const finishMulti = Math.max(
          Number(activeRunsRef.current?.[runId]?.bestMultiRun) || 0,
          Number(runBestMultiSyncRef.current[runId]) || 0,
          targetHit && targetOk ? targetM : 0
        )
        if (finishMulti > 0) {
          bumpSessionBestMulti(gSlug, finishMulti, gName)
        }
      }
      patchActiveRunInRef(runId, { status })
      scheduleActiveRunsUiFlush({ immediate: true })

    } catch (e) {
      log(`${gName || gSlug}: Start ging schief: ${e.message}`, `${gName || gSlug}: start failed: ${e.message}`)
      patchActiveRunInRef(runId, { status: 'failed' })
      scheduleActiveRunsUiFlush({ immediate: true })
    } finally {
      if (runnersRef.current[runId] === runner) delete runnersRef.current[runId]
      clearPendingHouseBetsForRun(pendingHouseBetMatchRef.current, runId)
      try {
        delete seenRoundKeysByRunRef.current[runId]
      } catch (_) {}
      try {
        delete seenRoundOrderByRunRef.current[runId]
      } catch (_) {}
      try {
        delete runBestMultiSyncRef.current[runId]
      } catch (_) {}
      try {
        delete hunterSpinSeqByRunRef.current[runId]
      } catch (_) {}
      try {
        const prefix = `${runId}:`
        for (const k of houseBetDeferredUiTimersRef.current.keys()) {
          if (String(k).startsWith(prefix)) {
            clearTimeout(houseBetDeferredUiTimersRef.current.get(k))
            houseBetDeferredUiTimersRef.current.delete(k)
          }
        }
      } catch (_) {}
    }
  }

  /** Nach dem laufenden Spin ist Schluss, auch für alles, was noch wartet. */
  const stopEverything = () => {
    for (const runner of Object.values(runnersRef.current)) if (runner) runner.stop = true
    setAuto(false)
    setQueue([])
    processedIdsRef.current.clear()
  }

  const stopAllRunners = () => {
    stopEverything()
    for (const tid of houseBetDeferredUiTimersRef.current.values()) {
      clearTimeout(tid)
    }
    houseBetDeferredUiTimersRef.current.clear()
    dismissedChallengeIdsRef.current.clear()
    clearHunterState()
    betShareIdRegistry.clearSession()
    void flushHunterBetHistory()
    log('Alles gestoppt, Warteschlange geleert', 'Everything stopped, queue cleared')
  }

  useRunControl('casino-hunter', stopAllRunners, totalSessionStats.profit, () => {
    for (const runner of Object.values(runnersRef.current)) if (runner) runner.stop = true
  }, totalSessionStats.wagered)

  const resetSession = () => {
    Object.keys(runnersRef.current).forEach(id => {
      runnersRef.current[id].stop = true
    })
    for (const tid of houseBetDeferredUiTimersRef.current.values()) {
      clearTimeout(tid)
    }
    houseBetDeferredUiTimersRef.current.clear()
    runnersRef.current = {}
    processedIdsRef.current.clear()
    dismissedChallengeIdsRef.current.clear()
    clearHunterState()
    betShareIdRegistry.clearSession()
    clearHunterBetHistoryBuffer()
    void flushHunterBetHistory()
    setQueue([])
    setActiveRuns({})
    activeRunsRef.current = {}
    setHunterSlotTargets({})
    const emptyStats = { wagered: 0, payout: 0, profit: 0 }
    totalSessionStatsRef.current = emptyStats
    totalStatsRef.current = emptyStats
    setTotalSessionStats(emptyStats)
    sessionBestMultiBySlotRef.current = {}
    setSessionBestMultiBySlot({})
    if (ENABLE_SESSION_NET_CHART) {
      sessionNetBufferRef.current.reset()
      sessionNetTotalSpinsRef.current = 0
      sessionSpinStartMsRef.current = null
      setSessionBetsPerSec(0)
      setSessionNetSeriesVersion((v) => v + 1)
      setSessionNetSpinCount(0)
    }
    setAuto(false)
  }

  const exportHubSession = useCallback(() => {
    const rows = spinExportRows(getChallengeHubRecentBets())
    if (!rows.length) {
      log('Es gibt noch keine Spins zum Exportieren.', 'There are no spins to export yet.')
      return
    }
    void (async () => {
      try {
        const api = typeof window !== 'undefined' ? window.electronAPI : null
        if (!api?.exportSpins) {
          log('Exportieren geht nur in der App.', 'Exporting only works in the app.')
          return
        }
        const r = await api.exportSpins(rows)
        if (r?.cancelled) return
        if (r?.ok) log(`${rows.length} Spins exportiert: ${r.path || ''}`, `${rows.length} spins exported: ${r.path || ''}`)
        else log(`Export ging schief: ${r?.error || ''}`, `Export failed: ${r?.error || ''}`)
      } catch (e) {
        log(`Export ging schief: ${String(e?.message || e)}`, `Export failed: ${String(e?.message || e)}`)
      }
    })()
  }, [log])

  const startAllRunners = () => {
    if (queue.length === 0 && runningCount === 0) {
      processedIdsRef.current.clear()
      dismissedChallengeIdsRef.current.clear()
      clearHunterState()
    }
    setAuto(true)
  }

  /** Einen Eintrag aus der Warteschlange von Hand starten. */
  const startQueued = (runId) => {
    const item = queue.find((entry) => normalizeQueueItem(entry).runId === runId)
    if (!item || runningCount >= maxParallelClamped) return
    setQueue((q) => q.filter((entry) => entry !== item))
    startChallengeRun(item)
  }

  /** Ein laufender Run: Flag setzen — Schleife bricht nach dem aktuell laufenden Spin ab (nicht mitten in placeBet). */
  const stopRunByRunId = useCallback((runId) => {
    if (runnersRef.current[runId]) {
      runnersRef.current[runId].stop = true
    }
  }, [])

  const stopClaimedRuns = useCallback((challengeId) => {
    for (const run of Object.values(activeRunsRef.current)) {
      const runner = run.challengeId === challengeId && run.status === 'running' ? runnersRef.current[run.runId] : null
      if (runner) Object.assign(runner, { stop: true, reason: 'claimed' })
    }
  }, [])

  const pollClaimedWhileRunning = useCallback(async () => {
    if (!accessToken) return
    const running = Object.values(activeRunsRef.current).filter(
      (r) =>
        r?.status === 'running' &&
        r?.challengeId &&
        !String(r.challengeId).startsWith('local:')
    )
    if (running.length === 0) return

    const runningIds = new Set(running.map((r) => r.challengeId))
    let claimedPage = []
    try {
      const result = await fetchClaimedChallengesFirstPage(accessToken)
      claimedPage = result?.challenges || []
    } catch (err) {
      log(`Vergebene Challenges nicht geprüft: ${err?.message || err}`, `Claimed challenges not checked: ${err?.message || err}`)
      return
    }
    if (claimedPage.length === 0) return

    const claimedHits = claimedPage.filter((c) => runningIds.has(c.id))
    if (claimedHits.length === 0) return

    syncFromApiChallenges(claimedHits)
    const hitIds = new Set(claimedHits.map((c) => c.id))

    setChallenges((prev) =>
      prev.map((c) => {
        if (!hitIds.has(c.id)) return c
        const hit = claimedHits.find((h) => h.id === c.id)
        return {
          ...c,
          completedAt: hit?.completedAt || c.completedAt || new Date().toISOString(),
          active: false,
        }
      })
    )

    setQueue((q) => q.filter((item) => !hitIds.has(normalizeQueueItem(item).challengeId)))

    for (const hit of claimedHits) {
      processedIdsRef.current.add(hit.id)
      markChallengeCompleted(hit.id)
      const name = hit.gameName || hit.gameSlug || hit.id
      stopClaimedRuns(hit.id)
      log(`${name}: schon vergeben, Lauf wird beendet`, `${name}: already claimed, ending the run`)
    }
  }, [accessToken, log, stopClaimedRuns])

  useEffect(() => {
    if (!accessToken) return
    void pollClaimedWhileRunning()
    const interval = setInterval(() => {
      void pollClaimedWhileRunning()
    }, CLAIMED_POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [accessToken, pollClaimedWhileRunning])

  const restartRunByRunId = useCallback(
    (runId) => {
      const run = activeRunsRef.current?.[runId]
      if (!run?.challengeId) return
      const nextQueueItem = {
        runId: generateHunterRunId(),
        challengeId: run.challengeId,
        currencySlotIndex: Number.isFinite(Number(run.currencySlotIndex)) ? Number(run.currencySlotIndex) : 0,
        sourceCurrency: run.runSourceCurrency ? String(run.runSourceCurrency).toLowerCase() : sourceCurrency,
        slotSlug: run.slotSlug ? String(run.slotSlug).toLowerCase() : null,
        ...(run.forcedTargetCurrency ? { forcedTargetCurrency: String(run.forcedTargetCurrency).toLowerCase() } : {}),
      }

      // Remove old finished run card before starting/re-queueing.
      removeActiveRunFromRef(runId, { immediate: true })
      try {
        delete runBestMultiSyncRef.current[runId]
      } catch (_) {}
      try {
        delete hunterSpinSeqByRunRef.current[runId]
      } catch (_) {}
      dismissedChallengeIdsRef.current.delete(run.challengeId)
      processedIdsRef.current.add(run.challengeId)

      if (runningCount < maxParallelClamped) {
        void startChallengeRun(nextQueueItem)
        log(`${run.slotName}: neu gestartet`, `${run.slotName}: restarted`)
        return
      }
      setQueue((q) => [...q, nextQueueItem])
      log(`${run.slotName}: wieder in der Warteschlange`, `${run.slotName}: queued again`)
    },
    [log, maxParallelClamped, runningCount, removeActiveRunFromRef]
  )

  const removeRun = (runId) => {
    const snap = activeRunsRef.current[runId]
    const cid = snap?.challengeId
    if (runnersRef.current[runId]) {
      runnersRef.current[runId].stop = true
      delete runnersRef.current[runId]
    }
    removeActiveRunFromRef(runId, { immediate: true })
    setQueue((q) => q.filter((item) => normalizeQueueItem(item).runId !== runId))
    setTimeout(() => {
      if (!cid) return
      const anyOther =
        queueRef.current.some((x) => normalizeQueueItem(x).challengeId === cid) ||
        Object.values(activeRunsRef.current).some((r) => r.challengeId === cid)
      if (!anyOther) {
        dismissedChallengeIdsRef.current.add(cid)
        processedIdsRef.current.delete(cid)
      }
    }, 0)
  }

  const removeQueued = (runId) => {
    const item = queue.map(normalizeQueueItem).find((entry) => entry.runId === runId)
    // Sonst stünde die Challenge bei laufender Jagd sofort wieder in der Warteschlange.
    if (item) dismissedChallengeIdsRef.current.add(item.challengeId)
    setQueue((q) => q.filter((entry) => normalizeQueueItem(entry).runId !== runId))
  }

  const clearQueue = () => {
    for (const item of queue) dismissedChallengeIdsRef.current.add(normalizeQueueItem(item).challengeId)
    setQueue([])
  }

  const setQueuedCurrency = (runId, currency) =>
    setQueue((q) => q.map((entry) => (normalizeQueueItem(entry).runId === runId ? { ...entry, forcedTargetCurrency: currency } : entry)))

  const clearFinishedRuns = () => {
    for (const run of activeRunList) if (run.status !== 'running') removeActiveRunFromRef(run.id, { immediate: true })
  }

  const viewChallenge = useCallback((c) => {
    const prize = formatChallengePrize(c)
    return {
      name: c.gameName || c.gameSlug || c.game?.name || '',
      slug: c.gameSlug || c.game?.slug || '',
      prizeUsd: getPrizeUsd(c),
      prize: prize.main,
      prizeHint: prize.hint,
      eligible: isEligible(c),
      closed: Boolean(c.completedAt || c.active === false),
      running: runningCountByChallengeId[c.id] || 0,
      queued: queueCountByChallengeId[c.id] || 0,
    }
  }, [formatChallengePrize, getPrizeUsd, isEligible, runningCountByChallengeId, queueCountByChallengeId])

  const openInSlots = (c) => {
    const multi = Number(c.targetMultiplier)
    onSelectChallenge({
      gameSlug: c.gameSlug || c.game?.slug,
      gameName: c.gameName || c.game?.name || c.gameSlug,
      currency: targetCurrency || undefined,
      targetMultiplier: multi > 0 ? multi : undefined,
      minBetUsd: Number.isFinite(Number(c.minBetUsd)) ? Number(c.minBetUsd) : undefined,
    })
  }

  const queueRows = queue.flatMap((entry) => {
    const item = normalizeQueueItem(entry)
    const challenge = challenges.find((c) => c.id === item.challengeId)
    return challenge ? [{ runId: item.runId, challenge, prize: formatChallengePrize(challenge).main, currency: item.forcedTargetCurrency }] : []
  })

  const [openPanel, setOpenPanel] = useState({ feed: false, live: false })
  const [lean, setLean] = useState(isChallengeHubResourceMode)
  const facts = (
    <dl className="kit-facts">
      <Fact label={t('Ergebnis', 'Result')} tone={netTone(totalSessionStats.profit)}>{formatNet(totalSessionStats.profit)}</Fact>
      <Fact label={t('Umsatz', 'Wagered')}>{formatUsd(totalSessionStats.wagered)}</Fact>
      <Fact label="Spins">{formatCount(sessionNetSpinCount)}</Fact>
      <Fact label={t('Spins pro Sekunde', 'Spins per second')}>{sessionBetsPerSec > 0 ? formatTimes(sessionBetsPerSec).replace('×', '') : '—'}</Fact>
      {sessionTop && <Fact label={t('Bester Multiplikator', 'Best multiplier')}>{formatTimes(sessionTop.multi)}<small>{sessionTop.name}</small></Fact>}
    </dl>
  )
  const runsPanel = activeRunList.length > 0 && (
    <HunterRuns
      runs={activeRunList}
      runningCount={runningCount}
      maxParallel={maxParallelClamped}
      rates={rates}
      onStop={stopRunByRunId}
      onRestart={restartRunByRunId}
      onRemove={removeRun}
      onClearDone={clearFinishedRuns}
    />
  )
  const settingsPanel = (
    <HunterSettings
      field={field}
      isEu={isEuGoldCoins}
      auto={auto}
      lean={[lean, (on) => setLean(setChallengeHubResourceMode(on))]}
      canStop={hasAnythingToStop}
      maxParallel={CHALLENGE_PARALLEL_SLIDER_MAX}
      onStart={startAllRunners}
      onStop={stopAllRunners}
      slots={webSlots}
      onCreateOwn={createOwnChallenge}
      presets={userPresets}
      onSavePreset={savePreset}
      onLoadPreset={(preset) => changeSettings(pickHunterFilters(preset))}
      onDeletePreset={deletePreset}
      onDefaults={() => changeSettings(DEFAULT_HUNTER_FILTERS)}
      onExport={exportHubSession}
      onReset={resetSession}
    />
  )

  const matching = nextForQueue()
  return (
    <div className="kit kit-split">
      <div className="kit-main">
        {sessionNetSpinCount > 0 && (
          <section className="kit-panel">
            {facts}
            {!lean && <Chart values={sessionNetSeriesSnapshot} label={t('Ergebnis im Verlauf', 'Result over time')} />}
          </section>
        )}
        {runsPanel}
        {queueRows.length > 0 && (
          <HunterQueue
            rows={queueRows}
            full={runningCount >= maxParallelClamped}
            currencies={isEuGoldCoins ? null : hunterTargetCurrencyOptions}
            onCurrency={setQueuedCurrency}
            onStart={startQueued}
            onRemove={removeQueued}
            onClear={clearQueue}
            difficulty={difficultyByChallengeId}
            difficultyLoading={difficultyLoadingIds}
            onAnalyze={requestChallengeDifficulty}
          />
        )}
        <FoundChallenges
          challenges={challenges}
          view={viewChallenge}
          loading={loading}
          error={loadError}
          lastRefresh={lastRefresh}
          onRefresh={refreshChallenges}
          matching={matching.length}
          onQueueMatching={() => addToQueue(matching)}
          onQueue={(c) => addToQueue([c])}
          onOpenSlot={onSelectChallenge ? openInSlots : null}
          difficulty={difficultyByChallengeId}
          difficultyLoading={difficultyLoadingIds}
          onAnalyze={requestChallengeDifficulty}
        />
        {!lean && (
          <details className="kit-panel kit-fold" onToggle={(e) => setOpenPanel((prev) => ({ ...prev, feed: e.target.open }))}>
            <summary>{t('Spins und Treffer', 'Spins and hits')}</summary>
            {openPanel.feed && <HunterFeed />}
          </details>
        )}
        <details className="kit-panel kit-fold" onToggle={(e) => setOpenPanel((prev) => ({ ...prev, live: e.target.open }))}>
          <summary>{t('Live-Einsätze auf Stake', 'Live bets on Stake')}</summary>
          {openPanel.live && <LiveHouseBetsPanel accessToken={accessToken} />}
        </details>
        {logs.length > 0 && (
          <details className="kit-panel kit-fold">
            <summary>{t('Protokoll', 'Log')}</summary>
            <pre className="kit-log kit-scroll">{logs.join('\n')}</pre>
          </details>
        )}
      </div>
      {settingsPanel}
    </div>
  )
}
