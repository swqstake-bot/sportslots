import { describe, expect, it } from 'vitest'
import { pickForQueue, reachedLimit } from './hunterRules'

const challenge = (id, gameSlug) => ({ id, gameSlug })
const pick = (over) =>
  pickForQueue({ challenges: [], queue: [], runs: [], processed: new Set(), dismissed: new Set(), source: 'xrp', ...over }).map((c) => c.id)

describe('pickForQueue', () => {
  it('nimmt je Slot nur eine Challenge', () => {
    expect(pick({ challenges: [challenge('a', 'wanted'), challenge('b', 'Wanted'), challenge('c', 'sixsix')] })).toEqual(['a', 'c'])
  })
  it('lässt aus, was wartet, läuft, schon dran war oder entfernt wurde', () => {
    const challenges = ['q', 'r', 'p', 'd', 'x'].map((id) => challenge(id, `slot-${id}`))
    expect(
      pick({
        challenges,
        queue: [{ slotSlug: 'slot-q', sourceCurrency: 'xrp' }],
        runs: [{ status: 'running', slotSlug: 'slot-r', runSourceCurrency: 'xrp' }],
        processed: new Set(['p']),
        dismissed: new Set(['d']),
      })
    ).toEqual(['x'])
  })
  it('blockiert nicht durch beendete Läufe oder eine andere Währung', () => {
    expect(
      pick({
        challenges: [challenge('a', 'wanted')],
        queue: [{ slotSlug: 'wanted', sourceCurrency: 'btc' }],
        runs: [{ status: 'stopped', slotSlug: 'wanted', runSourceCurrency: 'xrp' }],
      })
    ).toEqual(['a'])
  })
})

describe('reachedLimit', () => {
  it('greift genau an der Grenze', () => {
    expect(reachedLimit(-5, { stopLoss: 5 })).toBe('stop_loss')
    expect(reachedLimit(-4.99, { stopLoss: 5 })).toBe(null)
    expect(reachedLimit(10, { stopProfit: 10 })).toBe('stop_profit')
  })
  it('ist bei 0 aus', () => {
    expect(reachedLimit(-1000, { stopLoss: 0, stopProfit: 0 })).toBe(null)
  })
})
