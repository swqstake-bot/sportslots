/**
 * Pragmatic: Freispiel-Gamble vor dem Bonus (Power of Merlin Megaways, vswayspowzeus).
 *
 * Ablauf (Mitschnitt vom 2026-12-27):
 *  doSpin  → na=b, trail=try~4;fs~10, g={bg:{…,ch_k:"n,y",ch_v:"0,1",end:"0"}}
 *  doBonus ind=1 (gamblen) → gewonnen: na=b, fs~14 → 18 → 22 → 26, bei 30 startet der Bonus (na=s, fs=1, fsmax=30)
 *                          → verloren: trail=fs~0, end:"1", na=s – der Bonus ist weg
 *  doBonus ind=0 (nehmen)  → na=s, fs=1, fsmax=<aktueller Stand>
 */

/** Nur Spiele, deren Gamble-Ablauf wir mitgeschnitten haben. */
const FS_GAMBLE_SYMBOLS = new Set(['vswayspowzeus'])

export const FS_GAMBLE_TARGETS = [14, 18, 22, 26, 30]
export const FS_GAMBLE_DEFAULT_TARGET = 30

export function supportsFsGamble({ symbol, slug } = {}) {
  if (symbol) return FS_GAMBLE_SYMBOLS.has(String(symbol).toLowerCase())
  return /power-of-merlin/i.test(String(slug || ''))
}

/** Ungültige Werte → 0 (= nicht gamblen, Freispiele nehmen). */
export function normalizeFsGambleTarget(value) {
  const n = Number(value)
  return FS_GAMBLE_TARGETS.includes(n) ? n : 0
}

/** Freispiel-Stand aus trail=…fs~N, sonst null. */
export function readTrailFreeSpins(raw) {
  const trail = String(raw || '').match(/(?:^|&)trail=([^&]*)/)?.[1]
  const fs = trail?.match(/(?:^|;)fs~(\d+)(?:;|$)/)?.[1]
  return fs == null ? null : parseInt(fs, 10)
}

/** Scatter (Symbol 1) auf dem Hauptfeld des auslösenden Spins; 4 oder mehr lösen den Bonus aus. */
export function countFsGambleScatters(raw) {
  const reels = String(raw || '').match(/[{,]main:\{(?:[^}]*?,)?s:"([\d,]+)"/)?.[1]
  if (!reels) return null
  const count = reels.split(',').filter((symbol) => symbol === '1').length
  return count > 0 ? count : null
}

/** Offene Gamble-Frage: { freeSpins, takeInd, gambleInd }, sonst null. */
export function parseFsGambleOffer(raw, symbol) {
  if (!supportsFsGamble({ symbol: symbol || 'unknown' })) return null
  const text = String(raw || '')
  if (!/(?:^|&)na=b(?:&|$)/.test(text)) return null
  const keys = text.match(/ch_k:"([^"]*)"/)?.[1]?.split(',') ?? []
  const takeInd = keys.indexOf('n')
  const gambleInd = keys.indexOf('y')
  const freeSpins = readTrailFreeSpins(text)
  if (takeInd < 0 || gambleInd < 0 || !freeSpins) return null
  return { freeSpins, takeInd, gambleInd }
}

/** Gamble gewonnen: Die Freispiele stehen bereit und sollen nicht vom Bot verspielt werden. */
export function isFsGambleWon(data) {
  const fsGamble = data?._pragmatic?.fsGamble
  return !!fsGamble && !fsGamble.lost
}

/** Kurztext für die Anzeige im Autospin. */
export function describeFsGamble({ from, freeSpins, lost }) {
  return lost
    ? `free spin gamble lost at ${freeSpins} spins, bonus gone`
    : `free spins gambled from ${from} to ${freeSpins}`
}

const FS_GAMBLE_STORAGE_KEY = 'slotbot_pragmatic_fs_gamble_target'

export function loadFsGambleTarget() {
  try {
    return normalizeFsGambleTarget(window.localStorage.getItem(FS_GAMBLE_STORAGE_KEY))
  } catch {
    return 0
  }
}

export function saveFsGambleTarget(target) {
  try {
    window.localStorage.setItem(FS_GAMBLE_STORAGE_KEY, String(normalizeFsGambleTarget(target)))
  } catch {
    // Speicher nicht verfügbar: Einstellung gilt nur für diese Sitzung.
  }
}
