import { useUiStore } from '../../store/uiStore'
import type { Language } from '../../i18n/useT'

function formatsFor(locale: string) {
  return {
    usd: new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    whole: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
    multi: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
  }
}

const FORMATS: Record<Language, ReturnType<typeof formatsFor>> = { de: formatsFor('de-DE'), en: formatsFor('en-US') }

/** Die bisherige Oberfläche ist durchgehend englisch. */
const current = (): Language => {
  const { shell, language } = useUiStore.getState()
  return shell === 'pult' ? language : 'en'
}

/** „0,20 $“ oder „$0.20“ */
export function formatUsd(value: number, language = current()): string {
  const amount = FORMATS[language].usd.format(value)
  return language === 'de' ? `${amount} $` : `$${amount}`
}

/** „+3,18 $“, „−14,60 $“, „0,00 $“ */
export function formatNet(value: number, language = current()): string {
  const rounded = Math.round(value * 100) / 100
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return `${sign}${formatUsd(Math.abs(rounded), language)}`
}

export function formatCount(value: number, language = current()): string {
  return FORMATS[language].whole.format(value)
}

export function formatPercent(value: number, language = current()): string {
  const amount = FORMATS[language].multi.format(value)
  return language === 'de' ? `${amount} %` : `${amount}%`
}

export function formatMulti(value: number, language = current()): string {
  if (value === 0) return '0'
  const { whole, multi } = FORMATS[language]
  return `${value >= 100 ? whole.format(value) : multi.format(value)}×`
}

export function netTone(value: number | null | undefined): 'up' | 'down' | 'flat' {
  if (value == null || Math.abs(value) < 0.005) return 'flat'
  return value > 0 ? 'up' : 'down'
}

/** Kleine Einsätze mit vier Nachkommastellen, sonst zwei; ohne Währung für Tabellen mit „$“ im Kopf. */
export function formatFine(value: number, language = current()): string {
  if (!Number.isFinite(value)) return '—'
  const digits = value !== 0 && Math.abs(value) < 0.1 ? 4 : 2
  return value.toLocaleString(language === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** „+0,0120 $“ oder „+$0.0120“ */
export function formatFineUsd(value: number, signed = false, language = current()): string {
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : ''
  const amount = formatFine(Math.abs(value), language)
  return `${sign}${language === 'de' ? `${amount} $` : `$${amount}`}`
}

/** Kleine Multiplikatoren genau: „1,98×“ */
export function formatTimes(value: number, language = current()): string {
  return `${formatFine(value, language)}×`
}

/** Ziel einer Challenge: „200×“, „1,25×“ */
export const formatTarget = (value: number): string => (Number.isInteger(value) && value > 0 ? formatMulti(value) : formatTimes(value))

/** Uhrzeit in beiden Sprachen mit 24 Stunden */
export const formatClock = (at: number | Date = Date.now()): string => new Date(at).toLocaleTimeString('de-DE')

/** Uhrzeit, an einem anderen Tag mit Datum davor */
export function formatWhen(at: number, language = current()): string {
  const date = new Date(at)
  if (date.toDateString() === new Date().toDateString()) return formatClock(at)
  return `${date.toLocaleDateString(language === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short' })}, ${formatClock(at).slice(0, 5)}`
}

/** Bestand einer Währung: höchstens acht Stellen, ohne Nullen am Ende */
export const formatAmount = (value: number, digits = 0, language = current()): string => value.toLocaleString(language === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: 8 })
