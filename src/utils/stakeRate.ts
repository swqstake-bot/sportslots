import { isGoldCoinCurrency } from '../components/Casino/utils/currencyMeta'
import { getT } from '../i18n/useT'

const USD_LIKE = new Set(['usd', 'usdc', 'usdt'])

/** true, wenn ein Dollar-Betrag sicher in diese Währung umgerechnet werden kann. */
export function hasStakeRate(currency: string, rates?: Record<string, number> | null): boolean {
  const code = String(currency || '').toLowerCase()
  if (USD_LIKE.has(code) || isGoldCoinCurrency(code)) return true
  return Number(rates?.[code]) > 0
}

/** Ohne Kurs würde aus 0,01 $ ein Einsatz von 0,01 BTC: dann lieber gar nicht spielen. */
export function missingRateMessage(currency: string): string {
  const code = String(currency || '').toUpperCase()
  return getT()(
    `Kein Wechselkurs für ${code}. Nicht gestartet, damit kein falscher Einsatz gespielt wird.`,
    `No exchange rate for ${code}. Not started, so no wrong stake is played.`
  )
}
