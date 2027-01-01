import { toUnits } from './formatAmount'
import { isPersistableStakeHouseBetShareId } from './stakeBetShareId'

const BEST_BET_ID_OVERALL_KEY = 'slotbot_hunter_best_betid_by_slug'

function getRateForCurrency(rates, tCurr) {
  const c = (tCurr || '').toLowerCase()
  if (c === 'usd' || c === 'usdc' || c === 'usdt') return 1
  return rates[c] || 0
}

/** Minor units → USD (wie im Spin-Loop: toUnits * Kurs) */
export function minorToUsd(amountMinor, currency, rates) {
  if (amountMinor == null || currency == null) return 0
  const n = Number(amountMinor)
  if (!Number.isFinite(n)) return 0
  const c = String(currency).toLowerCase()
  const r = getRateForCurrency(rates, c)
  if (!r) return 0
  return toUnits(n, c) * r
}
