import { convertMinorToUsdMajor } from './monetaryContract'
import { toMinor } from './formatAmount'
import { hasStakeRate } from '../../../utils/stakeRate'

/**
 * Einsatz für einen Slot der Bonus-Jagd: die höchste Stufe, die den gewünschten Einsatz nicht überschreitet.
 * Ohne diese Prüfung rundet der Anbieter still auf die nächste Stufe und spielt dabei auch mehr als gewählt.
 *
 * @param {number[] | null | undefined} levels Stufen aus der Session (Cent)
 * @param {number | null} wanted gewünschter Einsatz in Cent, null = kleinste Stufe
 * @returns {{ stake: number } | { tooHigh: number }} tooHigh = kleinste Stufe des Slots, wenn sie über
 *   dem Wunsch liegt; 0, wenn es weder Stufen noch einen Wunsch gibt
 */
export function stakeForSlot(levels, wanted) {
  const sorted = (levels || []).map(Number).filter((v) => v > 0).sort((a, b) => a - b)
  if (!sorted.length) return wanted > 0 ? { stake: wanted } : { tooHigh: 0 }
  if (wanted == null) return { stake: sorted[0] }
  const stake = sorted.filter((v) => v <= wanted).pop()
  return stake == null ? { tooHigh: sorted[0] } : { stake }
}

/**
 * Betrag in die Währung der Jagd umrechnen, immer abgerundet.
 * @returns {number | null} null, wenn ein Kurs fehlt
 */
export function convertMinorAmount(minor, from, to, rates) {
  if (from === to) return minor
  if (!hasStakeRate(from, rates) || !hasStakeRate(to, rates)) return null
  const usd = convertMinorToUsdMajor(minor, from, rates || {}).usd
  const one = convertMinorToUsdMajor(toMinor(1, to), to, rates || {}).usd
  return Math.floor((usd / one) * toMinor(1, to) + 1e-6)
}
