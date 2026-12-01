/** Pure helpers for the Stake FX map (currency code → USD per major unit). */

const USD_PEGS = ['usd', 'usdc', 'usdt']
// Stake.eu returns tiny/odd baseRates for gold/sweeps (HAR: gold≈0.000115).
// Workbench + slots treat GC/SC amounts as native major units (1:1) — always override.
const GOLD_COIN_PEGS = ['gold', 'sweeps', 'xgc', 'xsc', 'xswp', 'gc', 'sc']
const PEG_CODES = new Set([...USD_PEGS, ...GOLD_COIN_PEGS])

export function withCurrencyPegs(map) {
  const out = { ...(map || {}) }
  for (const peg of USD_PEGS) {
    if (!(Number(out[peg]) > 0)) out[peg] = 1
  }
  for (const peg of GOLD_COIN_PEGS) out[peg] = 1
  return out
}

/** `currencyConfiguration.baseRates` → { btc: 61199.5, … } (valid, positive rates only). */
export function parseBaseRates(baseRates) {
  const map = {}
  for (const r of Array.isArray(baseRates) ? baseRates : []) {
    const code = String(r?.currency || '').toLowerCase()
    const usdRate = Number(r?.baseRate)
    if (code && Number.isFinite(usdRate) && usdRate > 0) map[code] = usdRate
  }
  return map
}

/** True when the map holds at least one real rate — a failed fetch yields only the 1:1 pegs. */
export function hasMarketRates(map) {
  if (!map || typeof map !== 'object') return false
  return Object.keys(map).some((code) => !PEG_CODES.has(code) && Number(map[code]) > 0)
}

/** Merge rate maps; later maps win, but pegs-only/empty maps never replace anything. */
export function mergeCurrencyRates(...maps) {
  const out = {}
  for (const map of maps) {
    if (!hasMarketRates(map)) continue
    for (const [code, rate] of Object.entries(map)) {
      if (Number(rate) > 0) out[code] = Number(rate)
    }
  }
  return withCurrencyPegs(out)
}

const RETRY_DELAYS_MS = [15_000, 15_000, 30_000, 60_000, 120_000]

/** Delay before the next try after `failures` failed loads in a row (0-based). */
export function ratesRetryDelayMs(failures) {
  const i = Math.max(0, Math.floor(Number(failures) || 0))
  return RETRY_DELAYS_MS[Math.min(i, RETRY_DELAYS_MS.length - 1)]
}
