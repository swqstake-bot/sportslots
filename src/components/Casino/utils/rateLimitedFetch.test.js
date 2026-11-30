import { describe, it, expect } from 'vitest'
import { fetchAllRateLimited, isRateLimitMessage } from './rateLimitedFetch'

const limited = (id) => ({ failed: true, rateLimited: true, iid: id, error: 'Request limit reached.' })
const makeIds = (n) => Array.from({ length: n }, (_, i) => `house:${i}`)

describe('rateLimitedFetch', () => {
  it('recognises limit messages only', () => {
    expect(isRateLimitMessage('Request limit reached.')).toBe(true)
    expect(isRateLimitMessage('HTTP 429')).toBe(true)
    expect(isRateLimitMessage('Bet not found')).toBe(false)
  })

  it('loads every bet when the limit hits repeatedly, in order', async () => {
    const ids = makeIds(200)
    let budget = 40
    const waits = []
    const sleep = async (ms) => {
      if (ms >= 5000) {
        waits.push(ms)
        budget = 40
      }
    }
    const out = await fetchAllRateLimited(ids, async (id) => (budget-- > 0 ? { iid: id } : limited(id)), { sleep })
    expect(out).toEqual(ids.map((iid) => ({ iid })))
    expect(waits.length).toBeGreaterThan(0)
  })

  it('does not retry ordinary failures', async () => {
    let calls = 0
    const out = await fetchAllRateLimited(['a'], async (id) => (calls++, { failed: true, iid: id, error: 'not found' }), {
      sleep: async () => {},
    })
    expect(calls).toBe(1)
    expect(out[0].error).toBe('not found')
  })

  it('gives up on a permanent limit and reports every remaining id', async () => {
    const ids = makeIds(10)
    let calls = 0
    const out = await fetchAllRateLimited(ids, async (id) => (calls++, limited(id)), { sleep: async () => {} })
    expect(calls).toBeLessThan(15)
    expect(out.map((r) => r.iid)).toEqual(ids)
    expect(out.every((r) => r.failed)).toBe(true)
  })
})
