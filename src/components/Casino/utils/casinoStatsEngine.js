import { getMinorFactor } from './currencyMeta'
import { convertMinorToUsdMajor, netMinor } from './monetaryContract'

export function createEmptyCasinoAggregate() {
  return {
    spins: 0,
    totalWageredUsdMajor: 0,
    totalWonUsdMajor: 0,
    winCount: 0,
    lossCount: 0,
    breakEvenCount: 0,
    fxMissingCount: 0,
    fxValuatedCount: 0,
    biggestWinUsdMajor: 0,
    biggestMultiplier: 0,
    multiOver100xCount: 0,
    multiOver100xSum: 0,
    lastBalance: null,
    lastCurrency: null,
    lastEntryKey: null,
    bonusCount: 0,
  }
}

function toEntryKey(entry) {
  if (!entry || typeof entry !== 'object') return ''
  if (entry.roundId != null && String(entry.roundId).trim()) return `round:${String(entry.roundId)}`
  if (entry.id != null && String(entry.id).trim()) return `id:${String(entry.id)}`
  const ts = Number(entry.addedAt ?? 0)
  const slot = String(entry.slotSlug || '')
  return `ts:${Number.isFinite(ts) ? ts : 0}:${slot}`
}

const BET_SOURCE_PRIORITY = {
  housebets: 4,
  mybetupdated: 4,
  http_fallback: 2,
  placebet: 1,
}

function betEntrySourceRank(entry) {
  const src = String(entry?.source || '').toLowerCase()
  let rank = BET_SOURCE_PRIORITY[src] ?? 0
  if (entry?.houseBetReconciled) rank += 2
  return rank
}

/** Dedup für KPI/BetList: nur gleiche roundId. Nie per Stake|Win-Signatur — sonst kollabieren schnelle 0×-Losses. */
export function dedupeBetHistoryForAggregate(entries) {
  const list = Array.isArray(entries) ? entries : []
  const result = []
  const roundIndex = new Map()

  for (const entry of list) {
    const rid = entry?.roundId != null ? String(entry.roundId).trim() : ''
    if (rid) {
      const existingIdx = roundIndex.get(rid)
      if (existingIdx != null) {
        if (betEntrySourceRank(entry) >= betEntrySourceRank(result[existingIdx])) {
          const prev = result[existingIdx]
          result[existingIdx] = {
            ...entry,
            id: prev?.id ?? entry?.id,
            addedAt: prev?.addedAt ?? entry?.addedAt,
            shareIid: entry?.shareIid ?? prev?.shareIid,
            iid: entry?.iid ?? prev?.iid,
            roundId: prev?.roundId ?? entry?.roundId,
          }
        }
        continue
      }
      roundIndex.set(rid, result.length)
    }
    result.push(entry)
  }
  return result
}

function resolveUsdMajor(minorAmount, currencyCode, rates, snapshotMajor) {
  const snap = snapshotMajor == null ? null : Number(snapshotMajor)
  const minor = Number(minorAmount) || 0
  // Ignore poisoned 0-snapshots when the raw stake/win is non-zero (Number(null)===0 bug).
  if (snap != null && Number.isFinite(snap) && !(snap === 0 && minor > 0)) {
    return snap
  }
  const conv = convertMinorToUsdMajor(minorAmount, currencyCode, rates || {})
  if (conv?.fxStatus !== 'ok' || conv?.usd == null) return null
  const usd = Number(conv.usd)
  return Number.isFinite(usd) ? usd : null
}

function resolveLiveUsdMajor(minorAmount, currencyCode, rates) {
  const conv = convertMinorToUsdMajor(minorAmount, currencyCode, rates || {})
  if (conv?.fxStatus !== 'ok' || conv?.usd == null) return null
  const usd = Number(conv.usd)
  return Number.isFinite(usd) ? usd : null
}

export function applyCasinoSpinToAggregate(prev, entry, rates = {}) {
  const next = { ...(prev || createEmptyCasinoAggregate()) }
  const betMinor = Number(entry?.betAmount) || 0
  const isStoppedBonus = !!entry?.stoppedBonus
  const winMinorRaw = Number(entry?.winAmount) || 0
  const winMinor = isStoppedBonus ? 0 : winMinorRaw
  const currencyCode = String(entry?.currencyCode || 'usd').toLowerCase()
  const betUsd = resolveUsdMajor(betMinor, currencyCode, rates, entry?.betUsdSnapshotMajor)
  // Stop-on-bonus: nie Win-USD aus altem Snapshot zählen (Trigger-Spin raw win).
  const winUsd = isStoppedBonus
    ? 0
    : resolveUsdMajor(winMinor, currencyCode, rates, entry?.winUsdSnapshotMajor)

  next.spins += 1
  next.bonusCount = (Number(next.bonusCount) || 0) + (entry?.isBonus || isStoppedBonus ? 1 : 0)

  const hasBetUsd = typeof betUsd === 'number' && Number.isFinite(betUsd)
  const hasWinUsd = typeof winUsd === 'number' && Number.isFinite(winUsd)
  if (hasBetUsd && hasWinUsd) {
    next.totalWageredUsdMajor += betUsd
    next.totalWonUsdMajor += winUsd
    if (winUsd > next.biggestWinUsdMajor) next.biggestWinUsdMajor = winUsd
    next.fxValuatedCount += 1
  } else if (betMinor > 0 || winMinor > 0) {
    next.fxMissingCount += 1
  }

  const spinNetMinor = netMinor(winMinor, betMinor)
  if (spinNetMinor > 0) next.winCount += 1
  else if (spinNetMinor < 0) next.lossCount += 1
  else next.breakEvenCount += 1

  if (betMinor > 0 && winMinor > 0) {
    const m = winMinor / betMinor
    if (m > next.biggestMultiplier) next.biggestMultiplier = m
    if (m >= 100) {
      next.multiOver100xCount += 1
      next.multiOver100xSum += m
    }
  }

  if (entry?.balance != null) next.lastBalance = entry.balance
  if (entry?.currencyCode) next.lastCurrency = entry.currencyCode
  next.lastEntryKey = toEntryKey(entry)
  return next
}

export function recomputeCasinoAggregate(entries, rates = {}) {
  const list = dedupeBetHistoryForAggregate(Array.isArray(entries) ? entries : [])
  let agg = createEmptyCasinoAggregate()
  for (const entry of list) {
    agg = applyCasinoSpinToAggregate(agg, entry, rates)
  }
  return agg
}

export function aggregateToStatsSnapshot(agg, balanceView = {}) {
  const a = agg || createEmptyCasinoAggregate()
  const currentBalanceRaw =
    balanceView?.balanceFromPlaceBet ?? a.lastBalance ?? balanceView?.wsBalance ?? null
  // Session target only — never last spin currency (ARS↔SOL flicker on live balance FX).
  const balanceCurrency = String(balanceView?.effectiveTarget || a.lastCurrency || 'usd').toLowerCase()
  const currentBalanceUsd = currentBalanceRaw != null
    ? resolveLiveUsdMajor(currentBalanceRaw, balanceCurrency, balanceView?.rates || {})
    : null
  const sessionStartBalanceUsd = balanceView?.sessionStartBalance != null
    ? resolveLiveUsdMajor(balanceView.sessionStartBalance, balanceCurrency, balanceView?.rates || {})
    : null
  return {
    spins: a.spins,
    totalWagered: Math.round(a.totalWageredUsdMajor * 100),
    totalWon: Math.round(a.totalWonUsdMajor * 100),
    winCount: a.winCount,
    lossCount: a.lossCount,
    breakEvenCount: a.breakEvenCount,
    fxMissingCount: a.fxMissingCount,
    fxValuatedCount: a.fxValuatedCount,
    biggestWin: Math.round(a.biggestWinUsdMajor * 100),
    biggestMultiplier: a.biggestMultiplier,
    multiOver100xCount: a.multiOver100xCount,
    multiOver100xSum: a.multiOver100xSum,
    currentBalance: currentBalanceUsd != null ? Math.round(currentBalanceUsd * 100) : null,
    sessionStartBalance: sessionStartBalanceUsd != null ? Math.round(sessionStartBalanceUsd * 100) : null,
    currentBalanceRaw,
    currentBalanceCurrency: 'usd',
    bonusCount: a.bonusCount || 0,
  }
}

export function buildUsdSpinDelta(betMinor, winMinor, currencyCode, rates = {}) {
  const currency = String(currencyCode || 'usd').toLowerCase()
  const { fxStatus, fxRate } = convertMinorToUsdMajor(betMinor, currency, rates || {})
  if (fxStatus !== 'ok') return null
  // Nicht auf ganze Cent runden: bei 0,01 $ Einsatz machen Bruchteile einen großen Teil des Ergebnisses aus.
  const toUsd = (minor) => ((Number(minor) || 0) / getMinorFactor(currency)) * fxRate
  const wagered = toUsd(betMinor)
  const payout = Math.max(0, toUsd(winMinor))
  return { wagered, payout, profit: payout - wagered }
}

/**
 * USD majors (bet/win) for one bet-history row: frozen snapshot first, else live FX via rates.
 * Missing FX → 0 (chart only; KPIs count those as fxMissing via applyCasinoSpinToAggregate).
 */
export function entryUsdMajors(entry, rates = {}) {
  const curr = String(entry?.currencyCode || 'usd').toLowerCase()
  const isStoppedBonus = !!entry?.stoppedBonus
  const betMinor = Number(entry?.betAmount) || 0
  const winMinor = isStoppedBonus ? 0 : Number(entry?.winAmount) || 0
  const betUsd = resolveUsdMajor(betMinor, curr, rates, entry?.betUsdSnapshotMajor)
  const winUsd = isStoppedBonus ? 0 : resolveUsdMajor(winMinor, curr, rates, entry?.winUsdSnapshotMajor)
  return {
    betUsd: typeof betUsd === 'number' && Number.isFinite(betUsd) ? betUsd : 0,
    winUsd: typeof winUsd === 'number' && Number.isFinite(winUsd) ? winUsd : 0,
    valued: typeof betUsd === 'number' && Number.isFinite(betUsd) && typeof winUsd === 'number' && Number.isFinite(winUsd),
  }
}

/**
 * Balance (USD cents) of the most recently active session that has one, else null.
 * `sessions`: workbench publish payloads ({ stats, sessionBetsDeduped, sessionStartAt }).
 */
export function pickLatestSessionBalance(sessions) {
  let best = null
  let bestAt = -1
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const raw = s?.stats?.currentBalance
    if (raw == null || !Number.isFinite(Number(raw))) continue
    const bets = Array.isArray(s.sessionBetsDeduped) ? s.sessionBetsDeduped : []
    const at = Number(bets[bets.length - 1]?.addedAt) || Number(s.sessionStartAt) || 0
    if (at > bestAt) {
      bestAt = at
      best = Number(raw)
    }
  }
  return best
}

export function entryStableKey(entry) {
  return toEntryKey(entry)
}
