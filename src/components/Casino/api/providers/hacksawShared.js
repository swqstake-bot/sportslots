/**
 * Gemeinsame Hacksaw-Logik für hacksaw.js und leBandit.js
 */
import { logApiCall } from '../../utils/apiLogger'
import { extractRoundWinFromEvents } from '../../utils/parseBetResponse'

/** Basis-URL der Hacksaw Play API (Stake.com / default) */
export const HACKSAW_API_BASE = import.meta.env.DEV
  ? '/api/hacksaw/play'
  : 'https://d1oa92ndvzdrfz.cloudfront.net/api/play'

/** Stake.eu / social branding (HAR stakeeuspiele.har) */
export const HACKSAW_SOCIAL_API_BASE = 'https://rgs-social.hacksawgaming.com/api/play'
export const HACKSAW_STATIC_BASE = 'https://static-live.hacksawgaming.com'

/** User-Agent für Hacksaw-Requests */
export const HACKSAW_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/144.0.0.0'

/** Session-spezifische Play-API (EU social vs. CloudFront). */
export function sessionHacksawApiBase(session) {
  const base = session?.apiBase
  return typeof base === 'string' && base ? base.replace(/\/$/, '') : HACKSAW_API_BASE
}

/**
 * Partner-Config: env → Play-API-Base.
 * z.B. stake_eu.json → https://rgs-social.hacksawgaming.com/api → …/api/play
 */
export async function resolveHacksawPlayApiBase(partner, branding = 'default') {
  const p = String(partner || 'stake').trim() || 'stake'
  try {
    const res = await safeFetch(`${HACKSAW_STATIC_BASE}/launcher/configs/${encodeURIComponent(p)}.json`)
    if (res.ok) {
      const data = await res.json().catch(() => null)
      const env = String(data?.env || '').replace(/\/$/, '')
      if (env) return `${env}/play`
    }
  } catch {
    /* fallback below */
  }
  const b = String(branding || '').toLowerCase()
  if (b === 'social' || /_eu$/i.test(p) || p.toLowerCase().includes('stake_eu')) {
    return HACKSAW_SOCIAL_API_BASE
  }
  return HACKSAW_API_BASE
}

/** Live-Version aus static-live/{gameId}/version.json */
export async function resolveHacksawGameVersion(gameId, fallback = '1.22.0') {
  const id = String(gameId || '').trim()
  if (!id) return fallback
  try {
    const res = await safeFetch(`${HACKSAW_STATIC_BASE}/${encodeURIComponent(id)}/version.json?${Date.now()}`)
    if (res.ok) {
      const data = await res.json().catch(() => null)
      const v = String(data?.version || '').trim()
      if (v) return v
    }
  } catch {
    /* ignore */
  }
  return fallback
}

export const HACKSAW_CONTINUE_RETRY_MS = 3000
export const HACKSAW_CONTINUE_RETRY_MAX = 8

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

export function hacksawRoundNeedsContinue(data) {
  const r = data?.round
  if (!r?.roundId) return false
  return (
    r.status === 'wfwpc' ||
    (r.status === 'started' && Array.isArray(r.possibleActions) && r.possibleActions.length > 0)
  )
}

/** Bisheriger Rundengewinn (Minor) laut dieser Antwort, null wenn sie keine Events enthält. */
export function hacksawResponseWin(data) {
  const events = data?.round?.events
  return Array.isArray(events) && events.length > 0 ? extractRoundWinFromEvents(events) : null
}

export function isHacksawTimeoutLike(dataOrMessage) {
  const msg = String(
    typeof dataOrMessage === 'string' ? dataOrMessage : dataOrMessage?.statusMessage || ''
  ).toLowerCase()
  return msg.includes('timeout') || msg.includes('timed out')
}

export function isHacksawSessionClosed(dataOrMessage) {
  if (dataOrMessage?.statusCode === 20) return true
  const msg = String(
    typeof dataOrMessage === 'string' ? dataOrMessage : dataOrMessage?.statusMessage || ''
  ).toLowerCase()
  return (
    msg.includes('session abgelaufen') ||
    msg.includes('session expired') ||
    msg.includes('session timeout') ||
    msg.includes('err_is')
  )
}

export async function safeFetch(url, options = {}) {
  if (window.electronAPI?.proxyRequest) {
    const { method = 'GET', headers = {}, body } = options
    if (method === 'POST' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }
    try {
      const res = await window.electronAPI.proxyRequest({ url, method, headers, body })
      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        text: async () => res.data,
        json: async () => JSON.parse(res.data),
        url: res.finalUrl || url
      }
    } catch (e) {
      console.error('Proxy request failed', e)
      throw e
    }
  }
  return fetch(url, options)
}

/**
 * Session Keep-Alive – verhindert Session-Timeout.
 * @param {string} apiBase - HACKSAW_API_BASE
 * @param {{ token: string, sessionUuid: string, seq: number }} session
 * @param {{ treat404AsOk?: boolean }} [opts] - Bei 404 (Endpoint fehlt) trotzdem ok zurückgeben
 */
export async function sendHacksawKeepAlive(apiBase, session, opts = {}) {
  const req = { seq: session.seq, sessionUuid: session.sessionUuid }
  const t0 = Date.now()
  try {
    const res = await safeFetch(`${apiBase}/sessionKeepAlive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    })
    const data = res.ok ? await res.json() : null
    const treat404AsOk = opts.treat404AsOk !== false
    const is404 = res.status === 404
    const errMsg = (treat404AsOk && is404) ? null : (!res.ok ? `HTTP ${res.status}` : (data?.statusCode !== 0 ? data?.statusMessage : null))
    logApiCall({ type: 'hacksaw/sessionKeepAlive', endpoint: `${apiBase}/sessionKeepAlive`, request: req, response: data ?? { _status: res.status }, error: errMsg, durationMs: Date.now() - t0 })
    return { ok: (treat404AsOk && is404) || (res.ok && data?.statusCode === 0), data }
  } catch (e) {
    logApiCall({ type: 'hacksaw/sessionKeepAlive', endpoint: `${apiBase}/sessionKeepAlive`, request: req, response: null, error: String(e), durationMs: Date.now() - t0 })
    return { ok: false, data: null }
  }
}

/**
 * Prüft, ob die Response eine Spieler-Entscheidung erwartet (Donut Division, Le Pharaoh/Le Bandit Pick etc.).
 * @param {object} round
 * @param {string} [slotSlug]
 * @param {boolean} [gambleOnBonus] - Soll gegambelt werden? (true=gamble, false=collect)
 * @param {{ skipContinueIfBonusMinScatter?: number }} [options] - Bei 4-Scatter-Hunt: gamble für Upgrade-Chance
 * @returns {object|null} continueInstructions oder null
 */
function getRequiredContinueAction(round, slotSlug = '', gambleOnBonus = false, options = {}) {
  if (!round?.events?.length) return null
  const events = round.events
  const hasFeatureExit = events.some((e) => String(e?.etn || '').toLowerCase() === 'feature_exit')
  if (hasFeatureExit) return null

  // Pick-Event (Le Pharaoh, Le Bandit, Le Cowboy etc.): 3/4-Scatter → links/rechts wählen
  // possibleActions z.B. ["play", "gamble"] – "gamble" = Upgrade (3→4, 4→5 bei Le Cowboy)
  const pickEvent = events.find((e) => String(e?.etn || '').toLowerCase() === 'pick')
  const possibleActions = round.possibleActions || []
  if (pickEvent && Array.isArray(possibleActions) && possibleActions.length > 0) {
    // 4-Scatter-Hunt: gamble bei 3er-Pick. 5-Scatter-Hunt (Le Cowboy): gamble bei 3er + 4er-Pick
    const wantGamble = options.skipContinueIfBonusMinScatter >= 4 || gambleOnBonus
    if (wantGamble && possibleActions.includes('gamble')) return { action: 'gamble' }
    if (possibleActions.includes('play')) return { action: 'play' }
    return { action: possibleActions[0] }
  }

  // Bonus-Choice: feature_enter → Aktion gemäß bonusFeatureWon
  const featureEnter = events.find((e) => String(e?.etn || '').toLowerCase() === 'feature_enter')
  if (featureEnter?.c?.bonusFeatureWon) {
    const won = String(featureEnter.c.bonusFeatureWon || '').toLowerCase()
    
    // Bullets and Bounty: 3-Scatter Bonus (fs) hat Gamble-Option.
    if (slotSlug.includes('bullets-and-bounty') && won === 'fs') {
      return { action: gambleOnBonus ? 'gamble' : 'play' }
    }

    // Donut Division: fs_warehouse/fs_wild → immer warehouse
    if (won === 'fs_warehouse' || won === 'fs_wild') return { action: 'warehouse' }
    // Octo Attack: fs_1 = 3-Scatter-Bonus, fs_2 = Super-Freispiele
    if (won === 'fs_1' || won === 'fs_2') return { action: won }
  }

  return null
}

/**
 * Continue – win_presentation_complete oder Bonus-Choice (Donut Division, Le Pharaoh Pick etc.).
 * @param {string} apiBase - HACKSAW_API_BASE
 * @param {{ token: string, sessionUuid: string, seq: number }} session
 * @param {string} roundId
 * @param {object} [prevResponse] - vorherige Response, um required action zu ermitteln
 * @param {string} [slotSlug] - Slug des Slots
 * @param {boolean} [gambleOnBonus] - Soll gegambelt werden?
 * @param {{ skipContinueIfBonusMinScatter?: number }} [continueOptions] - Für Pick: gamble bei 4-Scatter-Hunt
 */
export async function sendHacksawContinue(apiBase, session, roundId, prevResponse, slotSlug, gambleOnBonus, continueOptions = {}) {
  const instructions = prevResponse?.round ? getRequiredContinueAction(prevResponse.round, slotSlug, gambleOnBonus, continueOptions) : null
  const continueInstructions = instructions ?? { action: 'win_presentation_complete' }
  const req = {
    seq: session.seq,
    sessionUuid: session.sessionUuid,
    roundId,
    continueInstructions,
  }
  const t0 = Date.now()
  const res = await safeFetch(`${apiBase}/bet`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })

  let data
  try {
    data = await res.json()
  } catch (e) {
    const errText = await res.text()
    logApiCall({ type: 'hacksaw/continue', endpoint: `${apiBase}/bet`, request: req, response: null, error: errText || String(e), durationMs: Date.now() - t0 })
    throw new Error(`Continue fehlgeschlagen: ${errText || res.status}`)
  }

  logApiCall({ type: 'hacksaw/continue', endpoint: `${apiBase}/bet`, request: req, response: data, error: !res.ok ? `HTTP ${res.status}` : data?.statusCode !== 0 ? data?.statusMessage : null, durationMs: Date.now() - t0 })

  if (!res.ok) {
    throw new Error(`Continue fehlgeschlagen: ${res.status}`)
  }
  if (data?.statusCode === 20) {
    const err = new Error('Session abgelaufen. Bitte Session neu starten.')
    err.sessionClosed = true
    throw err
  }

  return data
}

/**
 * Continue mit Retry bei Timeout — Bonus-Runden können länger dauern.
 */
export async function sendHacksawContinueWithRetry(
  apiBase,
  session,
  roundId,
  prevResponse,
  slotSlug,
  gambleOnBonus,
  continueOptions = {}
) {
  let lastData = null
  for (let attempt = 0; attempt < HACKSAW_CONTINUE_RETRY_MAX; attempt++) {
    try {
      const data = await sendHacksawContinue(
        apiBase,
        session,
        roundId,
        prevResponse,
        slotSlug,
        gambleOnBonus,
        continueOptions
      )
      lastData = data
      if (isHacksawSessionClosed(data)) {
        const err = new Error(data?.statusMessage || 'Session abgelaufen.')
        err.sessionClosed = true
        throw err
      }
      if (data?.statusCode === 0 || hacksawRoundNeedsContinue(data) || data?.statusCode === 1) {
        return data
      }
      if (isHacksawTimeoutLike(data) && attempt + 1 < HACKSAW_CONTINUE_RETRY_MAX) {
        await sleep(HACKSAW_CONTINUE_RETRY_MS)
        continue
      }
      return data
    } catch (e) {
      if (isHacksawSessionClosed(e)) throw e
      if (isHacksawTimeoutLike(e) && attempt + 1 < HACKSAW_CONTINUE_RETRY_MAX) {
        await sleep(HACKSAW_CONTINUE_RETRY_MS)
        continue
      }
      throw e
    }
  }
  return lastData
}

/**
 * Spielt offene Bonus-/Pick-Runden bis fertig (wfwpc / started+actions).
 * `roundWin` = Gewinn der Runde aus der letzten Antwort mit Events (null = keine gesehen).
 */
export async function drainHacksawContinues(apiBase, session, startData, slotSlug, gambleOnBonus, continueOptions = {}) {
  let currentData = startData
  let seq = session.seq
  let safety = 0
  let roundWin = hacksawResponseWin(startData)
  const onKeepAlive = continueOptions?.onKeepAlive

  while (hacksawRoundNeedsContinue(currentData) && safety++ < 150) {
    if (onKeepAlive && safety % 3 === 0) {
      try {
        await onKeepAlive({ ...session, seq })
      } catch {
        /* ignore */
      }
    }
    currentData = await sendHacksawContinueWithRetry(
      apiBase,
      { ...session, seq },
      currentData.round.roundId,
      currentData,
      slotSlug,
      gambleOnBonus,
      continueOptions
    )
    seq += 1
    roundWin = hacksawResponseWin(currentData) ?? roundWin
  }

  return { data: currentData, nextSeq: seq, roundWin }
}
