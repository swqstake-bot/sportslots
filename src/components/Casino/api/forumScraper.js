/**
 * Forum-Scraper: Lädt Stake-Community-Topic-URLs, extrahiert Bet-IIDs und holt Details via BetLookup.
 * Analog zum SSP – zum Prüfen/Verifizieren von Forum-Challenges.
 */

import { getT } from '../../../i18n/useT'
import { StakeApi } from '../../../api/client'
import { logApiCall } from '../utils/apiLogger'
import { fetchAllRateLimited, isRateLimitMessage } from '../utils/rateLimitedFetch'
import { isForumChallengeHtml } from '../utils/forumChallenge'
import { extractBetIds, findUnrecognizedBetIds } from '../utils/forumBetIds'

/**
 * Alle Wett-Typen — fehlende Fragmente ergaben „Unknown“ mit 0.00x.
 * EvolutionBet gibt es im Stake-Schema seit Dezember 2026 nicht mehr; ein unbekannter Typ lässt die ganze Abfrage scheitern.
 */
const BET_FIELDS = 'payoutMultiplier amount payout currency user { name __typename } __typename'
const BET_FRAGMENTS = ['CasinoBet', 'ThirdPartyBet', 'SoftswissBet', 'MultiplayerCrashBet', 'MultiplayerSlideBet']
  .map((t) => `... on ${t} { ${BET_FIELDS} updatedAt }`)
  .join('\n            ')

/** REST Bet-Preview (docs.stake.com) – Fallback wenn GraphQL scheitert */
async function fetchBetPreviewRest(iid, sessionToken) {
  if (!window.electronAPI?.proxyRequest) return null
  const urls = ['https://stake.com/api/bet/preview', 'https://stake.com/bet/preview']
  const headers = { 'Content-Type': 'application/json' }
  if (sessionToken) headers['x-access-token'] = sessionToken
  const bodies = [{ iid }, { betId: iid }]
  for (const apiUrl of urls) {
    for (const body of bodies) {
      try {
        const res = await window.electronAPI.proxyRequest({
          url: apiUrl,
          method: 'POST',
          headers,
          body,
        })
        if (res.status !== 200) continue
        const data = typeof res.data === 'string' ? JSON.parse(res.data || '{}') : res.data
        const bet = data?.bet
        if (!bet?.game) continue
        const g = bet.game
        return {
          id: bet.id,
          iid: bet.iid || iid,
          gameName: g?.name || 'Unknown',
          gameSlug: g?.slug || '',
          payoutMultiplier: g?.payoutMultiplier ?? 0,
          amount: g?.amount ?? 0,
          payout: g?.payout ?? 0,
          currency: (g?.currency || 'usd').toLowerCase(),
          updatedAt: bet.updatedAt || '',
          userName: bet.userId ? String(bet.userId).slice(0, 8) + '…' : 'Unknown',
          url: '',
        }
      } catch (_) {}
    }
  }
  return null
}

async function fetchBetDetails(accessToken, betIdentifier) {
  // accessToken is unused in Electron as StakeApi uses main process session
  const query = `
      query BetLookup($iid: String, $betId: String) {
        bet(iid: $iid, betId: $betId) {
          id
          iid
          type
          game {
            name
            slug
            __typename
          }
          bet {
            ${BET_FRAGMENTS}
            __typename
          }
          __typename
        }
      }
    `
  if (!betIdentifier || typeof betIdentifier !== 'string') return null

  // iid = Share-Identifier (house:123 oder casino:uuid). betId erwartet internes GUID – nur iid nutzen
  const match = /^(casino|house):(.+)$/i.exec(betIdentifier)
  const rawId = match ? match[2] : betIdentifier
  const houseId = /^\d+$/.test(rawId) ? `house:${rawId}` : betIdentifier
  const variants = [houseId, betIdentifier].filter((v, i, a) => v && a.indexOf(v) === i)

  const attempts = variants.map((v) => ({ iid: v }))

  for (const vars of attempts) {
    try {
      const res = await StakeApi.query(query, vars)
      const bet = res.data?.bet
      if (!bet?.bet) continue
      const b = bet.bet
      if (b.amount == null) {
        return { failed: true, iid: betIdentifier, error: getT()(`Wett-Typ ${b.__typename || '?'} nicht unterstützt`, `Bet type ${b.__typename || '?'} not supported`) }
      }
      const game = bet.game
      return {
        id: bet.id,
        iid: bet.iid || betIdentifier,
        gameName: game?.name || 'Unknown',
        gameSlug: game?.slug || '',
        payoutMultiplier: b.payoutMultiplier ?? 0,
        amount: b.amount ?? 0,
        payout: b.payout ?? 0,
        currency: (b.currency || 'usd').toLowerCase(),
        updatedAt: b.updatedAt || b.createdAt || '',
        // Stake liefert bei versteckten Wetten user: null
        userName: b.user?.name || (b.user === null ? 'Anonym' : 'Unknown'),
        anonymous: b.user === null,
        url: '',
      }
    } catch (e) {
      const msg = (e?.message || String(e)).toLowerCase()
      const skip = msg.includes('incorrect input') || msg.includes('not found') || msg.includes('valid unique id') || msg.includes('stringpattern')
      if (skip) continue
      console.warn('BetLookup', betIdentifier, e?.message || e)
      return { failed: true, iid: betIdentifier, error: e?.message || String(e), rateLimited: isRateLimitMessage(msg) }
    }
  }

  // GraphQL gescheitert → REST Bet-Preview (docs.stake.com) mit iid probieren
  let sessionToken = accessToken || null
  try {
    if (window.electronAPI?.getSessionToken) sessionToken = sessionToken || (await window.electronAPI.getSessionToken())
  } catch (_) {}
  const preview = await fetchBetPreviewRest(variants[0] || betIdentifier, sessionToken)
  return preview || { failed: true, iid: betIdentifier, error: getT()('Wette bei Stake nicht gefunden', 'Bet not found on Stake') }
}

/** Geladene Wetten dieser Sitzung — erneutes Laden eines Threads kostet so keine Abfragen. */
const betCache = new Map()

/**
 * Wetten zu IDs laden (mit Warten/Wiederholen bei Stake-Limit). Auch für „Fehlgeschlagene erneut laden“.
 * @returns {Promise<{ bets: object[], problems: { type: string, where: string, message: string }[] }>}
 */
export async function loadForumBets(ids, accessToken, onProgress) {
  const fetchCached = async (id) => {
    const bet = await fetchBetDetails(accessToken, id)
    if (bet && !bet.failed) betCache.set(id, bet)
    return bet
  }
  const missing = ids.filter((id) => !betCache.has(id))
  const cachedCount = ids.length - missing.length
  const results = await fetchAllRateLimited(missing, fetchCached, {
    onProgress: (done, _total, waitMs) =>
      onProgress?.(
        cachedCount + done,
        ids.length,
        getT()(`Wette ${cachedCount + done} von ${ids.length}`, `Bet ${cachedCount + done} of ${ids.length}`) +
          (waitMs ? getT()(`, Stake bremst, noch ${Math.round(waitMs / 1000)} Sekunden`, `, Stake is limiting, ${Math.round(waitMs / 1000)} seconds left`) : '')
      ),
  })
  const fresh = new Map(missing.map((id, i) => [id, results[i]]))
  const bets = []
  const problems = []
  const seen = new Set()
  for (const id of ids) {
    const b = betCache.get(id) || fresh.get(id)
    if (b?.failed) {
      problems.push({ type: 'bet', where: id, message: b.error })
    } else if (b) {
      // casino:123 und house:123 sind dieselbe Wette
      const key = b.id || b.iid
      if (seen.has(key)) continue
      seen.add(key)
      bets.push(b)
    }
  }
  return { bets, problems }
}

/** Basis-URL ohne /page/N/ und ohne ?page= – für Paginierung */
function getTopicBaseUrl(url) {
  try {
    const u = new URL(url.trim())
    u.hash = ''
    u.search = ''
    let path = u.pathname.replace(/\/page\/\d+\/?$/i, '')
    if (path.endsWith('/')) path = path.slice(0, -1)
    u.pathname = path || '/'
    return u.toString().replace(/\/$/, '')
  } catch {
    return url.replace(/\/page\/\d+\/?(\#.*)?$/i, '').replace(/\/?$/, '').split('?')[0].split('#')[0].trim()
  }
}

/** Nächste Seite aus <link rel="next"> / <a rel="next"> (IPS / Stake Community zuverlässiger als blind /page/N/) */
function extractRelNextHref(html) {
  if (!html || typeof html !== 'string') return null
  const patterns = [
    /<link[^>]*\brel=["']next["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i,
    /<link[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']next["'][^>]*>/i,
    /<a[^>]*\brel=["']next["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i,
    /<a[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']next["'][^>]*>/i,
  ]
  for (const re of patterns) {
    const m = html.match(re)
    if (m?.[1]) return m[1].replace(/&amp;/g, '&').trim()
  }
  return null
}

function absolutizeForumUrl(href, baseHref) {
  if (!href) return null
  try {
    return new URL(href, baseHref).href
  } catch {
    return null
  }
}

/** Liest Gesamtseitenanzahl aus Forum-HTML (Invision/Stake Community) */
function parseTotalPages(html) {
  if (!html || typeof html !== 'string') return null
  const m =
    html.match(/page\s+1\s+of\s+(\d+)/i)
    || html.match(/\bPage\s+1\s+of\s+(\d+)/i)
    || html.match(/data-ipspages=["'](\d+)["']/i)
    || html.match(/data-pages=["'](\d+)["']/i)
    || html.match(/class="[^"]*ipsPagination[^"]*"[^>]*data-pages=["'](\d+)["']/i)
    || html.match(/\/page\/(\d+)\/[^>]*>[\s\S]*?\blast\b/i)
  if (m) {
    const n = parseInt(m[1], 10)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  const topicPageMatches = html.match(/\/topic\/[^"'\s]*\/page\/(\d+)\//gi)
  if (topicPageMatches) {
    const nums = topicPageMatches
      .map((s) => {
        const x = /\/page\/(\d+)\//i.exec(s)
        return x ? parseInt(x[1], 10) : 0
      })
      .filter((n) => n > 0)
    if (nums.length) return Math.max(...nums)
  }
  const pageRefs = html.match(/\/page\/(\d+)\//g)
  if (pageRefs) {
    const nums = pageRefs
      .map((s) => parseInt(s.replace(/\D/g, ''), 10))
      .filter((n) => n > 0 && n <= 5000)
    return nums.length ? Math.max(...nums) : null
  }
  return null
}

/**
 * Fetch via Electron BrowserWindow + persist:stakecommunity-forum (Appeals Monitor pattern).
 * Never use Node proxyRequest for forum HTML — Cloudflare always 403s non-browser TLS/JA3.
 */
async function fetchForumPageViaSession(pageUrl, referer, allowChallenge = true) {
  if (!window.electronAPI?.forumFetchTopicHtml) return null
  const r = await window.electronAPI.forumFetchTopicHtml({ url: pageUrl, referer, allowChallenge })
  if (!r || r.skipped) return null
  const data = typeof r.data === 'string' ? r.data : ''
  if (!r.ok && !data) throw new Error(r.error || getT()('Seite konnte nicht geladen werden', 'Page could not be loaded'))
  const cloudflare = Boolean(r.cloudflare) || isForumChallengeHtml(data)
  return {
    status: cloudflare ? 403 : (r.status || 0),
    statusText: r.statusText || '',
    data,
    finalUrl: r.finalUrl || pageUrl,
    cloudflare,
  }
}

async function tryForumPageSessionThen404Fallback(pageUrl, referer, allowChallenge = true) {
  let res = await fetchForumPageViaSession(pageUrl, referer, allowChallenge)
  if (res && res.status === 404 && /\/page\/\d+\/?(\?.*)?$/.test(pageUrl)) {
    const alt = pageUrl.replace(/\/page\/(\d+)\/?(\?.*)?$/i, (_, n) => `/?page=${n}`)
    const res2 = await fetchForumPageViaSession(alt, referer, allowChallenge)
    if (res2 && res2.status === 200) return { ...res2, finalUrl: res2.finalUrl || alt }
  }
  return res
}

async function fetchForumPageSmart(pageUrl, referer, allowChallenge = true) {
  const res = await tryForumPageSessionThen404Fallback(pageUrl, referer, allowChallenge)
  if (res) return res
  throw new Error(
    getT()('Das Forum kann nur in der App geladen werden. Starte sie neu oder melde dich im Forum an und lade erneut.', 'The forum can only be loaded in the app. Restart it, or sign in to the forum and load again.')
  )
}

const PAGE_DELAY_MS = 1200
const cloudflareMessage = () => getT()('Cloudflare-Prüfung nicht abgeschlossen', 'Cloudflare check not completed')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function forumPageUrl(baseUrl, page) {
  const base = baseUrl.replace(/\/$/, '')
  return page <= 1 ? `${base}/` : `${base}/page/${page}/`
}

/**
 * Eine Thread-Seite laden. Zeigt Cloudflare eine Prüfung, öffnet sich das Forum-Fenster und der User bestätigt sie
 * selbst; danach wird dieselbe Seite nochmal geladen.
 */
async function fetchThreadPage(pageUrl, page, referer, onProgress, pageDelayMs) {
  let res = null
  try {
    res = await fetchForumPageSmart(pageUrl, referer, false)
  } catch {
    // Einmal wiederholen, bevor die Seite als fehlend gilt.
    await sleep(pageDelayMs * 2)
    res = await fetchForumPageSmart(pageUrl, referer, false)
  }
  if (res.cloudflare || res.status === 403) {
    onProgress?.(0, 0, getT()(`Cloudflare prüft Seite ${page}. Bitte im Fenster bestätigen.`, `Cloudflare is checking page ${page}. Please confirm in the window.`))
    res = await fetchForumPageSmart(pageUrl, referer, true)
  }
  return res
}

/** IDs und nicht erkannte IDs einer Seite einsammeln. */
function collectPage(html, page, allIds, problems, unrecognized) {
  const pageIds = extractBetIds(html)
  for (const id of pageIds) allIds.add(id)
  for (const raw of findUnrecognizedBetIds(html)) {
    if (unrecognized.has(raw)) continue
    unrecognized.add(raw)
    problems.push({ type: 'id', where: getT()(`Seite ${page}`, `Page ${page}`), message: getT()(`Bet-ID nicht erkannt: ${raw}`, `Bet ID not recognised: ${raw}`) })
  }
  return pageIds
}

/**
 * Lädt Forum-Thread (alle Seiten), extrahiert Bet-IIDs und holt Details.
 * Eine fehlende Seite beendet den Scan nicht; bei abgebrochener Cloudflare-Prüfung oder zwei Fehlern in Folge
 * werden die restlichen Seiten als fehlend gemeldet (Nachladen über retryForumPages).
 * @param {string} forumUrl - https://stakecommunity.com/topic/...
 * @param {string} accessToken - Unused in Electron
 * @param {Object} opts - { onProgress?: (done, total, label?) => void, maxBets?: number, pageDelayMs?: number }
 */
export async function scrapeForumBets(forumUrl, accessToken, opts = {}) {
  const { onProgress, maxBets = 9999, pageDelayMs = PAGE_DELAY_MS } = opts
  const url = (forumUrl || '').trim()
  if (!url || !url.includes('stakecommunity.com/topic/')) {
    throw new Error(getT()('Das ist kein Link zu einem Thread auf stakecommunity.com.', 'This is not a link to a thread on stakecommunity.com.'))
  }

  const baseUrl = getTopicBaseUrl(url)

  if (!window.electronAPI?.forumFetchTopicHtml) {
    throw new Error(getT()('Das Forum kann nur in der App geladen werden.', 'The forum can only be loaded in the app.'))
  }

  let referer = 'https://stakecommunity.com/'
  const allIds = new Set()
  /** Für die Fehler-Box: { type: 'page'|'id'|'bet', where, message, page? } */
  const problems = []
  const unrecognized = new Set()
  let totalPagesHint = 1
  let page = 0
  let failuresInRow = 0
  let currentUrl = forumPageUrl(baseUrl, 1)
  const visited = new Set()
  const maxPages = 100
  const startedAt = Date.now()
  const missingPage = (n, message) => problems.push({ type: 'page', page: n, where: getT()(`Seite ${n}`, `Page ${n}`), message })

  while (page < maxPages && currentUrl && !visited.has(currentUrl)) {
    visited.add(currentUrl)
    page += 1
    onProgress?.(0, 0, totalPagesHint > 1 ? getT()(`Seite ${page} von ${totalPagesHint}`, `Page ${page} of ${totalPagesHint}`) : getT()(`Seite ${page}`, `Page ${page}`))

    let error = ''
    let stop = false
    let html = ''
    let resolvedBase = currentUrl
    try {
      const res = await fetchThreadPage(currentUrl, page, referer, onProgress, pageDelayMs)
      html = typeof res.data === 'string' ? res.data : String(res.data ?? '')
      resolvedBase = res.finalUrl || currentUrl
      if (res.cloudflare || res.status === 403) {
        error = cloudflareMessage()
        stop = true
      } else if (res.status === 404 && page > 1 && page > totalPagesHint) {
        break // normales Ende der Paginierung
      } else if (res.status === 404 || res.status >= 500) {
        error = `HTTP ${res.status}`
      }
    } catch (e) {
      error = e?.message || String(e)
    }

    let nextUrl = null
    if (error) {
      failuresInRow += 1
      logApiCall({
        type: 'forum/scrape/page',
        endpoint: currentUrl,
        request: { page, totalPagesHint },
        response: { finalUrl: resolvedBase, htmlPreview: html.slice(0, 400) },
        error,
        durationMs: null,
      })
      missingPage(page, error)
      if (stop || failuresInRow >= 2) {
        for (let n = page + 1; n <= totalPagesHint; n++) missingPage(n, getT()(`nicht geladen (${error})`, `not loaded (${error})`))
        break
      }
      if (page < totalPagesHint) nextUrl = forumPageUrl(baseUrl, page + 1)
    } else {
      failuresInRow = 0
      referer = resolvedBase
      if (page === 1) {
        const parsed = parseTotalPages(html)
        if (parsed) totalPagesHint = Math.min(parsed, maxPages)
      }
      const pageIds = collectPage(html, page, allIds, problems, unrecognized)
      const relNextRaw = extractRelNextHref(html)
      const relNext = relNextRaw ? absolutizeForumUrl(relNextRaw, resolvedBase) : null
      if (relNext && relNext !== currentUrl) nextUrl = relNext
      else if (page < totalPagesHint) nextUrl = forumPageUrl(baseUrl, page + 1)
      else if (totalPagesHint === 1 && pageIds.length > 0) nextUrl = forumPageUrl(baseUrl, page + 1)
    }

    currentUrl = nextUrl
    if (currentUrl) await sleep(pageDelayMs)
  }

  const ids = Array.from(allIds)
  if (ids.length === 0) {
    logApiCall({
      type: 'forum/scrape',
      endpoint: baseUrl,
      request: { maxBets },
      response: { totalScraped: 0, totalWithDetails: 0, totalPages: page },
      error: null,
      durationMs: Date.now() - startedAt,
    })
    return { bets: [], problems, totalScraped: 0, totalWithDetails: 0, totalPages: page }
  }

  const toFetch = ids.slice(0, maxBets)
  const loaded = await loadForumBets(toFetch, accessToken, onProgress)
  const { bets } = loaded
  problems.push(...loaded.problems)

  const out = {
    bets,
    problems,
    totalScraped: ids.length,
    totalWithDetails: bets.length,
    totalPages: page,
  }
  logApiCall({
    type: 'forum/scrape',
    endpoint: baseUrl,
    request: { maxBets },
    response: {
      totalScraped: out.totalScraped,
      totalWithDetails: out.totalWithDetails,
      totalPages: out.totalPages,
      problems,
    },
    error: null,
    durationMs: Date.now() - startedAt,
  })
  return out
}

/**
 * Fehlende Thread-Seiten nachladen („Fehlende Seiten erneut laden“).
 * @param {string} forumUrl
 * @param {number[]} pages
 */
export async function retryForumPages(forumUrl, pages, accessToken, opts = {}) {
  const { onProgress, pageDelayMs = PAGE_DELAY_MS } = opts
  const baseUrl = getTopicBaseUrl(forumUrl)
  const allIds = new Set()
  const problems = []
  const unrecognized = new Set()
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]
    const missing = (n, message) => problems.push({ type: 'page', page: n, where: getT()(`Seite ${n}`, `Page ${n}`), message })
    onProgress?.(i, pages.length, getT()(`Seite ${page}, ${i + 1} von ${pages.length}`, `Page ${page}, ${i + 1} of ${pages.length}`))
    try {
      const res = await fetchThreadPage(forumPageUrl(baseUrl, page), page, forumPageUrl(baseUrl, 1), onProgress, pageDelayMs)
      if (res.cloudflare || res.status === 403) {
        for (const n of pages.slice(i)) missing(n, cloudflareMessage())
        break
      }
      if (res.status >= 400) missing(page, `HTTP ${res.status}`)
      else collectPage(String(res.data ?? ''), page, allIds, problems, unrecognized)
    } catch (e) {
      missing(page, e?.message || String(e))
    }
    if (i + 1 < pages.length) await sleep(pageDelayMs)
  }
  const loaded = await loadForumBets([...allIds], accessToken, onProgress)
  return { bets: loaded.bets, problems: [...problems, ...loaded.problems], totalScraped: allIds.size }
}
