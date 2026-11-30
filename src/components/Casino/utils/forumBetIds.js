/** Stake-Bet-IDs (house:<Zahl> / casino:<uuid>) aus Forum-HTML lesen — auch kodiert, mit Kommas oder Leerzeichen. */

function decodeForumText(html) {
  return String(html || '')
    .replace(/&amp;/gi, '&')
    .replace(/%25(?=3a|2c)/gi, '%')
    .replace(/%3a|&#x0*3a;|&#0*58;|&colon;/gi, ':')
    .replace(/%2c|&#x0*2c;|&#0*44;|&comma;/gi, ',')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
}

// 1) house:537,134,637,134 (Tausender-Kommas)  2) house:123456 / casino:uuid
// 3) „House: 537134637134“ mit Leerzeichen — nur lange Zahlen/UUIDs, sonst träfe es Fließtext („house: 500000“).
const BET_ID_REGEX =
  /(casino|house)(?:[ \t]*:[ \t]*(\d{1,3}(?:,\d{3}){2,})(?![\d,]*\d)|:([a-f0-9-]+)|[ \t]*:[ \t]*(\d{9,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))/gi

function normalizeBetId(prefix, rawId) {
  const r = String(rawId || '').replace(/,/g, '').toLowerCase()
  if (r.length < 6 || r.length > 100 || /^-+$/.test(r)) return null
  return `${prefix.toLowerCase()}:${r}`
}

/** @returns {string[]} eindeutige IDs in Reihenfolge des Auftretens */
export function extractBetIds(html) {
  const ids = new Set()
  for (const m of decodeForumText(html).matchAll(BET_ID_REGEX)) {
    const id = normalizeBetId(m[1], m[2] || m[3] || m[4])
    if (id) ids.add(id)
  }
  return [...ids]
}

/** Text, der wie eine Bet-ID aussieht, aber nicht als ID erkannt wurde (für die Fehler-Box). */
export function findUnrecognizedBetIds(html) {
  const rest = decodeForumText(String(html || '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')).replace(
    BET_ID_REGEX,
    (full, prefix, a, b, c) => (normalizeBetId(prefix, a || b || c) ? ' ' : full)
  )
  const out = new Set()
  for (const m of rest.matchAll(/\b(?:casino|house)\s*[:#=]\s*[a-z0-9][a-z0-9.,-]{3,80}/gi)) {
    // Erst ab 5 Ziffern — sonst träfe es normalen Text.
    if ((m[0].match(/\d/g) || []).length >= 5) out.add(m[0].replace(/\s+/g, ' ').replace(/[.,-]+$/, ''))
  }
  return [...out]
}
