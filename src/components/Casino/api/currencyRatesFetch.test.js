import { beforeEach, describe, expect, it, vi } from 'vitest'

const query = vi.fn()
vi.mock('../../../api/client', () => ({ StakeApi: { query: (...args) => query(...args) } }))
vi.mock('../utils/apiLogger', () => ({ logApiCall: vi.fn() }))

const KEY = 'slotbot_currency_rates_cache'
const ok = (baseRates) => ({ data: { currencyConfiguration: { baseRates } } })
let store

async function load() {
  vi.resetModules()
  return (await import('./stakeChallenges')).fetchCurrencyRates
}

describe('fetchCurrencyRates', () => {
  beforeEach(() => {
    query.mockReset()
    store = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    })
  })

  it('queries without the isAcp argument Stake removed, needs no token, caches real rates', async () => {
    query.mockResolvedValue(ok([{ currency: 'btc', baseRate: 61199.51 }]))
    const fetchCurrencyRates = await load()
    expect(await fetchCurrencyRates('')).toMatchObject({ btc: 61199.51, usd: 1 })
    const [gql, variables] = query.mock.calls[0]
    expect(gql).not.toContain('isAcp')
    expect(variables).toEqual({})
    expect(JSON.parse(store.get(KEY)).map.btc).toBe(61199.51)
    await fetchCurrencyRates('')
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('never caches a pegs-only result and retries on the next call', async () => {
    query.mockRejectedValueOnce(new Error('Unknown argument "isAcp"'))
    query.mockResolvedValueOnce(ok([]))
    query.mockResolvedValueOnce(ok([{ currency: 'eth', baseRate: 1713.5 }]))
    const fetchCurrencyRates = await load()
    expect((await fetchCurrencyRates('')).eth).toBeUndefined()
    expect((await fetchCurrencyRates('')).eth).toBeUndefined()
    expect(store.has(KEY)).toBe(false)
    expect((await fetchCurrencyRates('')).eth).toBe(1713.5)
  })

  it('ignores a fresh but pegs-only cache entry', async () => {
    store.set(KEY, JSON.stringify({ ts: Date.now(), map: { usd: 1, gold: 1 } }))
    query.mockResolvedValue(ok([{ currency: 'ltc', baseRate: 43.5 }]))
    expect((await (await load())('')).ltc).toBe(43.5)
  })

  it('a failed forced refresh keeps recent good rates', async () => {
    query.mockResolvedValueOnce(ok([{ currency: 'btc', baseRate: 60000 }]))
    query.mockRejectedValueOnce(new Error('boom'))
    const fetchCurrencyRates = await load()
    await fetchCurrencyRates('')
    expect((await fetchCurrencyRates('', { force: true })).btc).toBe(60000)
  })

  it('shares one request between slots mounting at once', async () => {
    query.mockResolvedValue(ok([{ currency: 'btc', baseRate: 60000 }]))
    const fetchCurrencyRates = await load()
    await Promise.all([fetchCurrencyRates(''), fetchCurrencyRates(''), fetchCurrencyRates('')])
    expect(query).toHaveBeenCalledTimes(1)
  })
})
