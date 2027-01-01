/**
 * Zuletzt gewählter Einsatz (minor units, wie betLevels) pro Slot-Slug.
 * localStorage — gleiches Muster wie slotCurrencyConfig.
 */

const STORAGE_KEY = 'slotbot_slot_last_bet_amounts'

/**
 * @param {string} slotSlug
 * @returns {number | null}
 */
export function getSlotBetAmount(slotSlug) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const obj = JSON.parse(raw)
    const n = Number(obj?.[slotSlug])
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

/**
 * @param {string} slotSlug
 * @param {number} amountMinor
 */
export function setSlotBetAmount(slotSlug, amountMinor) {
  if (!slotSlug) return
  const n = Number(amountMinor)
  if (!Number.isFinite(n) || n <= 0) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const obj = raw ? JSON.parse(raw) : {}
    obj[slotSlug] = n
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj))
  } catch {
    // ignore
  }
}

/**
 * @param {number[]} levels
 * @param {number | null} target
 * @returns {number | null}
 */
export function pickClosestBetLevel(levels, target) {
  if (!Array.isArray(levels) || levels.length === 0) return null
  if (target == null || !Number.isFinite(target) || target <= 0) return null
  if (levels.includes(target)) return target
  return levels.reduce((best, l) => (Math.abs(l - target) < Math.abs(best - target) ? l : best), levels[0])
}

/**
 * Einsatz für eine neue Session: Mindesteinsatz-Vorgabe, sonst der bisherige Einsatz.
 * Ohne echte Levels bleibt er unverändert.
 * @param {{ levels?: number[] | null, current: number, minPick?: number | null }} opts
 * @returns {number}
 */
export function resolveSessionBet({ levels, current, minPick = null }) {
  if (minPick != null) return minPick
  return pickClosestBetLevel(levels, current) ?? current
}

/**
 * Levels für die Auswahl, ergänzt um den aktuellen Einsatz, falls er fehlt.
 * @param {number[]} levels
 * @param {number} amount
 * @returns {number[]}
 */
export function withBetLevel(levels, amount) {
  if (!Number.isFinite(amount) || amount <= 0 || levels.includes(amount)) return levels
  return [...levels, amount].sort((a, b) => a - b)
}

/**
 * Höchstes Level, dessen USD-Wert den Betrag nicht übersteigt; sonst das kleinste.
 * Auch ohne Wechselkurs das kleinste, damit nie mehr gesetzt wird als gewünscht.
 * @param {number[]} levels
 * @param {number} usd
 * @param {(level: number) => number | null} toUsd
 * @returns {number}
 */
export function pickBetLevelAtMost(levels, usd, toUsd) {
  const sorted = [...levels].sort((a, b) => a - b)
  let pick = sorted[0]
  for (const level of sorted) {
    const value = toUsd(level)
    if (value == null || !Number.isFinite(value)) return sorted[0]
    // Ein halber Cent Spielraum für Rundung beim Umrechnen.
    if (value <= usd + 0.005) pick = level
  }
  return pick
}

/**
 * @param {number[]} levels
 * @param {number} current
 * @param {1 | -1} direction
 * @returns {number}
 */
export function stepBetLevel(levels, current, direction) {
  const sorted = [...levels].sort((a, b) => a - b)
  if (direction > 0) return sorted.find((l) => l > current) ?? sorted[sorted.length - 1]
  return sorted.filter((l) => l < current).pop() ?? sorted[0]
}

const LEVELS_KEY = 'slotbot_slot_bet_levels_v1'
const LEVELS_MAX = 200

function readLevelStore() {
  try {
    const obj = JSON.parse(localStorage.getItem(LEVELS_KEY) || '{}')
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}
  } catch {
    return {}
  }
}

/**
 * Echte Einsatz-Levels der letzten Session, je Slot und Spielwährung.
 * @param {string} slotSlug
 * @param {string} currency
 * @returns {number[] | null}
 */
export function getSlotBetLevels(slotSlug, currency) {
  const levels = readLevelStore()[`${slotSlug}|${currency}`]
  return Array.isArray(levels) && levels.length && levels.every((l) => Number.isFinite(l) && l > 0) ? levels : null
}

/**
 * @param {string} slotSlug
 * @param {string} currency
 * @param {number[]} levels
 */
export function setSlotBetLevels(slotSlug, currency, levels) {
  if (!slotSlug || !currency || !Array.isArray(levels) || !levels.length) return
  try {
    const store = readLevelStore()
    const key = `${slotSlug}|${currency}`
    if (JSON.stringify(store[key]) === JSON.stringify(levels)) return
    delete store[key]
    store[key] = levels
    const keys = Object.keys(store)
    for (const old of keys.slice(0, Math.max(0, keys.length - LEVELS_MAX))) delete store[old]
    localStorage.setItem(LEVELS_KEY, JSON.stringify(store))
  } catch {
    // Speicher voll oder gesperrt: Levels kommen dann erst mit der nächsten Session
  }
}
