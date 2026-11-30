import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isForumChallengeHtml } from '../utils/forumChallenge'

vi.mock('../../../api/client', () => ({
  StakeApi: {
    query: async (_q, { iid }) => ({
      data: {
        bet: {
          id: iid,
          iid,
          game: { name: 'G', slug: 'g' },
          bet: { __typename: 'ThirdPartyBet', payoutMultiplier: 2, amount: 1, payout: 2, currency: 'usd', user: null },
        },
      },
    }),
  },
}))
vi.mock('../utils/apiLogger', () => ({ logApiCall: () => {} }))

const { scrapeForumBets, retryForumPages } = await import('./forumScraper')

const URL_ = 'https://stakecommunity.com/topic/1-x/'
const OPTS = { pageDelayMs: 0 }
const post = (n) => `<div data-role="commentContent">house:${100000000000 + n}</div> Page 1 of 5`
const pageNo = (url) => Number(/\/page\/(\d+)\//.exec(url)?.[1] || 1)
const page = (n) => ({ ok: true, status: 200, data: post(n) })
const blocked = { ok: true, status: 403, data: '<title>Nur einen Moment…</title>', cloudflare: true }

let prevWindow
beforeEach(() => {
  prevWindow = globalThis.window
})
afterEach(() => {
  globalThis.window = prevWindow
})
function mockForum(fn) {
  globalThis.window = { electronAPI: { proxyRequest: async () => ({ status: 404 }), forumFetchTopicHtml: vi.fn(fn) } }
  return globalThis.window.electronAPI.forumFetchTopicHtml
}

describe('scrapeForumBets paging', () => {
  it('asks for the challenge on a later page and then loads all pages', async () => {
    let solved = false
    const labels = []
    mockForum(async ({ url, allowChallenge }) => {
      if (pageNo(url) === 2 && !solved) {
        if (!allowChallenge) return blocked
        solved = true
      }
      return page(pageNo(url))
    })
    const r = await scrapeForumBets(URL_, 't', { ...OPTS, onProgress: (_d, _t, l) => labels.push(l) })
    expect(r.bets).toHaveLength(5)
    expect(r.problems).toEqual([])
    expect(labels.some((l) => l.includes('Cloudflare-Prüfung auf Seite 2'))).toBe(true)
  })

  it('reports all remaining pages when the challenge is not solved, and reloads them', async () => {
    let solved = false
    const fetch = mockForum(async ({ url }) => (pageNo(url) >= 2 && !solved ? blocked : page(pageNo(url))))
    const r = await scrapeForumBets(URL_, 't', OPTS)
    expect(r.bets).toHaveLength(1)
    expect(r.problems.map((p) => p.page)).toEqual([2, 3, 4, 5])
    expect(fetch.mock.calls.filter(([c]) => c.allowChallenge)).toHaveLength(1)
    solved = true
    const again = await retryForumPages(URL_, [2, 3, 4, 5], 't', OPTS)
    expect(again.bets).toHaveLength(4)
    expect(again.problems).toEqual([])
  })

  it('skips one failing page but continues', async () => {
    mockForum(async ({ url }) => (pageNo(url) === 3 ? { ok: false, error: 'ERR_TIMED_OUT', data: '' } : page(pageNo(url))))
    const r = await scrapeForumBets(URL_, 't', OPTS)
    expect(r.bets).toHaveLength(4)
    expect(r.problems).toEqual([{ type: 'page', page: 3, where: 'Seite 3', message: 'ERR_TIMED_OUT' }])
  })
})

describe('isForumChallengeHtml', () => {
  it('detects localised challenge pages', () => {
    expect(isForumChallengeHtml('<title>Just a moment...</title>')).toBe(true)
    expect(isForumChallengeHtml('<title>Nur einen Moment…</title>')).toBe(true)
    expect(isForumChallengeHtml('<script>window._cf_chl_opt={}</script>')).toBe(true)
  })
  it('does not flag normal pages with Cloudflare scripts', () => {
    expect(
      isForumChallengeHtml('<div data-role="commentContent">just a moment...</div><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js">')
    ).toBe(false)
  })
})
