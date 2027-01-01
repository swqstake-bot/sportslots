import { getT } from '../../i18n/useT'
import { finishedBetBucket, getCashoutValue, resolveCashoutMultiplierForBet } from '../../services/cashoutService'
import type { SportBet, SportBetOutcome } from '../../store/userStore'
import { convertToUsd } from '../../utils/monetaryContract'
import { formatFine, formatUsd } from '../Pult/pultFormat'

const OPEN = new Set(['active', 'confirmed', 'pending', 'open'])

export const isOpenBet = (bet: SportBet): boolean => Boolean(bet.active) || OPEN.has(String(bet.status ?? '').toLowerCase())

export const canCashOut = (bet: SportBet): boolean => isOpenBet(bet) && !bet.cashoutDisabled && getCashoutValue(bet) > 0 && resolveCashoutMultiplierForBet(bet) > 0

export function isLiveFixture(fixture: SportBetOutcome['fixture'] | undefined): boolean {
  const status = fixture?.eventStatus
  return Boolean(status) && (status?.clock != null || ['live', 'in_play', 'inplay'].includes(String(status?.matchStatus ?? '').toLowerCase()))
}

export const isLiveBet = (bet: SportBet): boolean => (bet.outcomes ?? []).some((leg) => isLiveFixture(leg?.fixture))

export const usdOf = (amount: number, currency: string, rates: Record<string, number>): number | null => convertToUsd(amount, currency, 'major', rates).usdAmount

/** In Dollar; ohne Kurs der Betrag in der eigenen Währung statt „0,00 $“. */
export function moneyText(amount: number, currency: string, rates: Record<string, number>): string {
  const usd = usdOf(amount, currency, rates)
  return usd == null ? `${formatFine(amount)} ${String(currency).toUpperCase()}` : formatUsd(usd)
}

export function statusText(bet: SportBet): string {
  const t = getT()
  if (isOpenBet(bet)) return t('Offen', 'Open')
  return { won: t('Gewonnen', 'Won'), lost: t('Verloren', 'Lost'), cashout: t('Ausgezahlt', 'Cashed out'), void: t('Storniert', 'Void') }[finishedBetBucket(bet)]
}

export function legState(leg: SportBetOutcome): 'won' | 'lost' | 'void' | 'open' {
  const status = String(leg?.status ?? '').toLowerCase()
  if (status === 'won' || status === 'win') return 'won'
  if (status === 'lost' || status === 'loss') return 'lost'
  if (['void', 'cancelled', 'refunded'].includes(status)) return 'void'
  return 'open'
}
