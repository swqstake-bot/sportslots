import { canonicalizeGoldCoinCode, isGoldCoinCurrency } from './currencyMeta'

/**
 * houseBets ↔ placeBet reconcile for slot bet history (moved out of SlotControl so it can be tested).
 */

export const FALLBACK_RECONCILE_WINDOW_MS = 60000
/** Stop-on-bonus: User kann den Bonus länger als 60s spielen — Settlement muss die offene Zeile treffen. */
export const STOPPED_BONUS_RECONCILE_WINDOW_MS = 30 * 60 * 1000
export const PENDING_HOUSE_RECONCILE_SOURCES = new Set(['placebet', 'http_fallback'])
/** Half a minor unit (+ float slack): what rounding a win to cents/satoshis can move it. */
const MINOR_ROUNDING_TOLERANCE = 0.51

/** WS emits camelCase (`houseBets`); reconcile/orphan paths always use lowercase. */
export function normalizeBetHistorySource(source) {
  return String(source || 'unknown').trim().toLowerCase()
}

/** Normalize currency for bet-history signatures (gold ↔ XGC, sweeps ↔ XSC). */
export function betHistoryCurrencyKey(code) {
  const c = String(code || '').toLowerCase()
  if (isGoldCoinCurrency(c)) return canonicalizeGoldCoinCode(c)
  return c
}

/** Pick win amount without net+gross double-count (placeBet often gross, house sometimes net). */
export function housePayoutMultiplierFromAmounts(bet, win) {
  const b = Number(bet) || 0
  const w = Number(win) || 0
  if (b <= 0 || w < 0) return NaN
  return w / b
}

export function resolveReconcileWin(placeWin, houseWin, bet, payoutMultiplier) {
  const p = Number(placeWin) || 0
  const h = Number(houseWin) || 0
  const b = Number(bet) || 0
  const m = Number(payoutMultiplier) || 0
  if (h <= 0 && p <= 0) return 0
  if (h <= 0) return p
  if (p <= 0) return h
  // One side net, other gross (±stake).
  if (b > 0 && Math.abs(h + b - p) <= Math.max(1, b * 0.05)) return p
  if (b > 0 && Math.abs(p + b - h) <= Math.max(1, b * 0.05)) return h
  if (m > 0 && b > 0) {
    const expected = m * b
    return Math.abs(p - expected) <= Math.abs(h - expected) ? p : h
  }
  // House is source of truth when both look like full payouts.
  return h
}

export function findPendingRowForHouseReconcile(
  prev,
  { betAmount, parsedWin, payoutMultiplier, signature, now, sessionStartAt }
) {
  // 1) Prefer newest unreconciled stop-on-bonus row (Hacksaw: otherwise FIFO steals settlement → duplicate wins).
  let bonusIdx = -1
  let bonusAt = -Infinity
  for (let i = 0; i < prev.length; i++) {
    const row = prev[i]
    if (sessionStartAt && (row?.addedAt ?? 0) < sessionStartAt) continue
    if (!row?.stoppedBonus) continue
    // Noch nicht geöffneter Bonus kann bei Stake nicht abgerechnet sein (Runde offen). Ohne diese Sperre
    // „klaut“ die verspätete House-Bet des VORHERIGEN Spins die Bonus-Zeile (Hushbough: Open + Bet-ID weg).
    if (row?.awaitOpenBeforeSettle && !row?.bonusOpenedAt) continue
    if (!PENDING_HOUSE_RECONCILE_SOURCES.has(normalizeBetHistorySource(row?.source))) continue
    if (row?.houseBetReconciled) continue
    if ((now - Number(row?.addedAt || 0)) > STOPPED_BONUS_RECONCILE_WINDOW_MS) continue
    const at = Number(row?.addedAt) || 0
    if (at >= bonusAt) {
      bonusAt = at
      bonusIdx = i
    }
  }
  if (bonusIdx >= 0) return bonusIdx

  const houseMultiRaw = Number(payoutMultiplier)
  const houseMulti =
    Number.isFinite(houseMultiRaw) && houseMultiRaw >= 0
      ? houseMultiRaw
      : betAmount > 0 && parsedWin >= 0
        ? parsedWin / betAmount
        : NaN

  // 2) Match open placeBet by multi (+ soft stake). Prevents house wins painting onto older 0×
  //    pending rows while the real win placeBet still shows → brief double win on chart/stats.
  let bestIdx = -1
  let bestScore = -Infinity
  for (let i = 0; i < prev.length; i++) {
    const row = prev[i]
    if (sessionStartAt && (row?.addedAt ?? 0) < sessionStartAt) continue
    if (!PENDING_HOUSE_RECONCILE_SOURCES.has(normalizeBetHistorySource(row?.source))) continue
    if (row?.houseBetReconciled) continue
    if (row?.stoppedBonus) continue
    const age = now - Number(row?.addedAt || 0)
    if (age > FALLBACK_RECONCILE_WINDOW_MS) continue

    const rowBet = Number(row?.betAmount) || 0
    const rowWin = Number(row?.stoppedBonus ? 0 : row?.winAmount) || 0
    if (rowBet <= 0) continue
    if (betAmount > 0) {
      const tol = Math.max(1, Math.max(rowBet, betAmount) * 0.55)
      if (Math.abs(rowBet - betAmount) > tol) continue
    }
    const rowMulti = rowWin / rowBet
    if (!Number.isFinite(rowMulti) || rowMulti < 0) continue

    let multiScore = 0.5
    if (Number.isFinite(houseMulti)) {
      const rel = Math.abs(houseMulti - rowMulti) / Math.max(houseMulti, rowMulti, 1e-9)
      const abs = Math.abs(houseMulti - rowMulti)
      // placeBet-Win ist auf die Minor-Unit gerundet: 0,8× auf 2 ¢ = 1,6 ¢ → 2 ¢ (Zeile zeigt 1,0×).
      // Ohne diese Toleranz fand der House-Bet seine eigene Zeile nicht, fiel auf FIFO zurück, malte
      // seinen Gewinn auf eine fremde 0×-Zeile und die echte Gewinnzeile zählte zusätzlich → Doppelgewinn.
      const roundedToRow = Math.abs(rowWin - houseMulti * rowBet) <= MINOR_ROUNDING_TOLERANCE
      if (rel > 0.08 && abs > 0.15 && !roundedToRow) continue
      multiScore = roundedToRow ? 1 : 1 - Math.min(1, rel)
    }
    // Better multi first; among equals prefer oldest (FIFO for identical 0×).
    const score = multiScore * 1_000_000 + age
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  if (bestIdx >= 0) return bestIdx

  // 3) FIFO fallback when multi unknown / no multi match.
  let fifoIdx = -1
  let fifoAt = Infinity
  for (let i = 0; i < prev.length; i++) {
    const row = prev[i]
    if (sessionStartAt && (row?.addedAt ?? 0) < sessionStartAt) continue
    if (!PENDING_HOUSE_RECONCILE_SOURCES.has(normalizeBetHistorySource(row?.source))) continue
    if (row?.houseBetReconciled) continue
    if (row?.stoppedBonus) continue
    if ((now - Number(row?.addedAt || 0)) > FALLBACK_RECONCILE_WINDOW_MS) continue
    const at = Number(row?.addedAt) || 0
    if (at < fifoAt) {
      fifoAt = at
      fifoIdx = i
    }
  }
  if (fifoIdx >= 0) return fifoIdx

  for (let i = prev.length - 1; i >= 0; i--) {
    const row = prev[i]
    if ((now - Number(row?.addedAt || 0)) > FALLBACK_RECONCILE_WINDOW_MS) break
    if (!PENDING_HOUSE_RECONCILE_SOURCES.has(normalizeBetHistorySource(row?.source))) continue
    if (row?.houseBetReconciled) continue
    const rowCurr = betHistoryCurrencyKey(row?.currencyCode || 'usd')
    const rowSig = `${rowCurr}|${Number(row?.betAmount) || 0}|${Number(row?.winAmount) || 0}|${row?.isBonus ? 1 : 0}`
    if (rowSig === signature) return i
  }
  return -1
}

/**
 * Bet/win a reconciled row keeps.
 * Stake Engine: placeBet comes straight from the RGS (exact bet + payout of *this* round); houseBets only
 * add the share id. A house settlement paired with the wrong row (fast autospin, house before placeBet)
 * must therefore never rewrite the amounts — it used to copy a win onto a 0× row while the real win row
 * kept its own, so Net/ROI showed profit while the balance fell. Stopped bonuses are the exception: their
 * win is only known from the house settlement after the user played the bonus.
 */
export function settleHouseReconcileAmounts({
  stakeEngine = false,
  wasStoppedBonus = false,
  placeBet,
  placeWin,
  houseBet,
  houseWin,
  payoutMultiplier,
  goldCoin = false,
}) {
  const pBet = Math.max(Number(placeBet) || 0, 0)
  const pWin = Math.max(Number(placeWin) || 0, 0)
  const hBet = Number(houseBet) || 0
  const hWin = Number(houseWin) || 0
  if (stakeEngine && !wasStoppedBonus && pBet > 0) {
    return { bet: pBet, win: pWin, fromPlaceBet: true }
  }
  let bet = hBet > 0 ? hBet : pBet
  // Guard: poisoned house major→minor (1 SC read as 1¢) vs placeBet 100¢.
  if (goldCoin && pBet > 0 && hBet > 0 && pBet >= hBet * 50 && pBet <= hBet * 150) {
    bet = pBet
  }
  const win = resolveReconcileWin(pWin, hWin, bet, payoutMultiplier)
  return { bet, win, fromPlaceBet: false }
}
