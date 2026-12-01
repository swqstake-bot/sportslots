import { useEffect, useState } from 'react'
import { fetchCurrencyRates } from '../api/stakeChallenges'
import { hasMarketRates, ratesRetryDelayMs } from '../utils/currencyRates'

/**
 * Stake FX rates, independent of the access token (the Electron main process holds the session).
 * Retries until real rates arrive, then stays frozen: a changing map would re-value the running
 * session and re-trigger the challenge min-bet pick in SlotControl.
 */
export function useCurrencyRates() {
  const [rates, setRates] = useState({})
  useEffect(() => {
    let cancelled = false
    let timer = null
    let failures = 0
    const load = async () => {
      let map = null
      try {
        map = await fetchCurrencyRates('')
      } catch {
        /* retry below */
      }
      if (cancelled) return
      if (hasMarketRates(map)) {
        setRates(map)
        return
      }
      // Keep the pegs (USD/GC/SC) usable meanwhile, without changing identity on every retry.
      setRates((prev) => (Object.keys(prev).length ? prev : map || prev))
      timer = setTimeout(load, ratesRetryDelayMs(failures))
      failures += 1
    }
    void load()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [])
  return rates
}
