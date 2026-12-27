/**
 * Pragmatic: Freispiel-Gamble vor dem Bonus (Power of Merlin und Power of Thor Megaways).
 *
 * Power of Merlin (Mitschnitt vom 2026-12-27):
 *  doSpin  → na=b, trail=try~4;fs~10, g={bg:{…,ch_k:"n,y",ch_v:"0,1",end:"0"}}
 *  doBonus ind=1 (gamblen) → gewonnen: na=b, fs~14 → 18 → 22 → 26, bei 30 startet der Bonus (na=s, fs=1, fsmax=30)
 *                          → verloren: trail=fs~0, end:"1", na=s – der Bonus ist weg
 *  doBonus ind=0 (nehmen)  → na=s, fs=1, fsmax=<aktueller Stand>
 *
 * Power of Thor (Mitschnitt vom 2026-12-27), gleiche ind-Werte, aber der Stand steht in wins/status:
 *  doSpin  → na=b, wins=10,14,18,22, status=1,0,0,0 (die 1 markiert den aktuellen Stand), end=0
 *  doBonus ind=1 → gewonnen: status=0,1,0,0 → …, bei 22 startet der Bonus (na=s, fs=1, fsmax=22)
 *                → verloren: end=1 ohne fs, na=c – nur der Gewinn des auslösenden Spins wird noch abgeholt
 */

/** Nur Spiele, deren Gamble-Ablauf wir mitgeschnitten haben. */
const FS_GAMBLE_GAMES = [
  { symbol: 'vswayspowzeus', slug: /power-of-merlin/i, max: 30 },
  { symbol: 'vswayshammthor', slug: /power-of-thor/i, max: 22 },
]

export const FS_GAMBLE_TARGETS = [14, 18, 22, 26, 30]
export const FS_GAMBLE_DEFAULT_TARGET = 30

function findFsGambleGame({ symbol, slug } = {}) {
  if (symbol) return FS_GAMBLE_GAMES.find((game) => game.symbol === String(symbol).toLowerCase())
  return FS_GAMBLE_GAMES.find((game) => game.slug.test(String(slug || '')))
}

export function supportsFsGamble(game) {
  return !!findFsGambleGame(game)
}

/** Höchste Freispiel-Zahl, die sich in diesem Spiel ergamblen lässt (0 = kein Gamble). */
export function maxFsGambleTarget(game) {
  return findFsGambleGame(game)?.max ?? 0
}

/** Ungültige Werte → 0 (= nicht gamblen, Freispiele nehmen). */
export function normalizeFsGambleTarget(value) {
  const n = Number(value)
  return FS_GAMBLE_TARGETS.includes(n) ? n : 0
}

/** Freispiel-Stand aus trail=…fs~N, sonst null. */
function readTrailFreeSpins(raw) {
  const trail = String(raw || '').match(/(?:^|&)trail=([^&]*)/)?.[1]
  const fs = trail?.match(/(?:^|;)fs~(\d+)(?:;|$)/)?.[1]
  return fs == null ? null : parseInt(fs, 10)
}

/** Power of Thor: Freispiel-Stand aus wins/status; 0 = verloren, null = keine Leiter in der Antwort. */
function readLadderFreeSpins(raw) {
  const params = new URLSearchParams(String(raw || ''))
  const wins = params.get('wins')?.split(',') ?? []
  const level = params.get('status')?.split(',').indexOf('1') ?? -1
  const freeSpins = parseInt(wins[level], 10)
  if (!freeSpins) return null
  return params.get('end') === '1' && !params.has('fs') ? 0 : freeSpins
}

/** Freispiel-Stand nach einem Gamble-Schritt; 0 = verloren, null = unbekannt. */
export function readFsGambleSpins(raw) {
  return readTrailFreeSpins(raw) ?? readLadderFreeSpins(raw)
}

/** Scatter (Symbol 1) im auslösenden Spin; 4 oder mehr lösen den Bonus aus. */
export function countFsGambleScatters(raw) {
  const text = String(raw || '')
  const reels = (text.match(/[{,]main:\{(?:[^}]*?,)?s:"([\d,]+)"/) ?? text.match(/(?:^|&)s=([\d,]+)/))?.[1]
  if (!reels) return null
  const count = reels.split(',').filter((symbol) => symbol === '1').length
  return count > 0 ? count : null
}

/** Offene Gamble-Frage: { freeSpins, takeInd, gambleInd }, sonst null. */
export function parseFsGambleOffer(raw, symbol) {
  if (!supportsFsGamble({ symbol: symbol || 'unknown' })) return null
  const text = String(raw || '')
  if (!/(?:^|&)na=b(?:&|$)/.test(text)) return null
  const ladderSpins = readLadderFreeSpins(text)
  if (ladderSpins) return { freeSpins: ladderSpins, takeInd: 0, gambleInd: 1 }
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
