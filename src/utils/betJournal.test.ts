import { describe, expect, it } from 'vitest'
import {
  aggregateBy,
  classifyResult,
  filterEntries,
  groupKey,
  mergeFinishedBet,
  oddsBand,
  summarize,
  type BetJournalEntry,
} from './betJournal'

const rates = { btc: 100000 }

const entry = (over: Partial<BetJournalEntry>): BetJournalEntry => ({
  id: Math.random().toString(36).slice(2),
  source: 'autobet',
  createdAt: Date.UTC(2026, 11, 5, 12),
  legs: 3,
  totalOdds: 4,
  stakeUsd: 10,
  result: 'lost',
  payoutUsd: 0,
  ...over,
})

describe('classifyResult', () => {
  it('maps Stake statuses', () => {
    expect(classifyResult({ status: 'active', payout: 0 })).toBe('pending')
    expect(classifyResult({ status: 'settled', payout: 0 })).toBe('lost')
    expect(classifyResult({ status: 'settled', payout: 5 })).toBe('won')
    expect(classifyResult({ status: 'cashout', payout: 5 })).toBe('cashout')
    expect(classifyResult({ status: 'cancelled', payout: 5 })).toBe('void')
  })
})

describe('mergeFinishedBet', () => {
  it('adds the result to a pending tagged entry', () => {
    const pending = entry({ id: 'a', result: 'pending', stakeUsd: 10, payoutUsd: undefined, strategy: 'Favorites' })
    const merged = mergeFinishedBet(pending, { id: 'a', status: 'settled', amount: 0.0001, payout: 0.0003, currency: 'btc' }, rates, 1)
    expect(merged).toMatchObject({ id: 'a', strategy: 'Favorites', result: 'won', stakeUsd: 10, settledAt: 1 })
    expect(merged?.payoutUsd).toBeCloseTo(30)
  })

  it('creates an untagged entry for unknown bets', () => {
    const merged = mergeFinishedBet(undefined, {
      id: 'b',
      status: 'settled',
      amount: 2,
      payout: 0,
      currency: 'usd',
      createdAt: '2026-12-01T10:00:00Z',
      potentialMultiplier: 6.5,
      outcomes: [{}, {}],
    }, rates)
    expect(merged).toMatchObject({ source: 'untagged', legs: 2, totalOdds: 6.5, stakeUsd: 2, payoutUsd: 0, result: 'lost' })
  })

  it('ignores open bets and already settled entries', () => {
    expect(mergeFinishedBet(undefined, { id: 'c', status: 'active' }, rates)).toBeNull()
    expect(mergeFinishedBet(entry({ id: 'd', result: 'won' }), { id: 'd', status: 'settled', payout: 1 }, rates)).toBeNull()
  })

  it('refunds void bets', () => {
    const merged = mergeFinishedBet(undefined, { id: 'e', status: 'cancelled', amount: 3, payout: 3, currency: 'usd' }, rates)
    expect(merged).toMatchObject({ result: 'void', stakeUsd: 3, payoutUsd: 3 })
  })
})

describe('summarize', () => {
  it('computes ROI and hit rate over settled bets only', () => {
    const s = summarize([
      entry({ result: 'won', payoutUsd: 40 }),
      entry({ result: 'lost' }),
      entry({ result: 'cashout', payoutUsd: 15 }),
      entry({ result: 'pending', payoutUsd: undefined }),
      entry({ result: 'void', payoutUsd: 10 }),
    ])
    expect(s).toMatchObject({ bets: 5, settled: 3, pending: 1, won: 2, stakeUsd: 30, returnUsd: 55, netUsd: 25 })
    expect(s.roiPct).toBeCloseTo(83.33, 1)
    expect(s.hitRatePct).toBeCloseTo(66.67, 1)
  })

  it('has no ROI without settled stake', () => {
    expect(summarize([entry({ result: 'pending' })]).roiPct).toBeNull()
  })
})

describe('grouping', () => {
  it('bands odds and legs', () => {
    expect(oddsBand(1.5)).toBe('under 2')
    expect(oddsBand(7)).toBe('5 – 10')
    expect(oddsBand(250)).toBe('100+')
    expect(groupKey(entry({ legs: 9 }), 'legs')).toBe('6+')
  })

  it('keeps the natural order for legs', () => {
    const buckets = aggregateBy([entry({ legs: 4 }), entry({ legs: 2 }), entry({ legs: 2 })], 'legs')
    expect(buckets.map((b) => [b.key, b.bets])).toEqual([['2', 2], ['4', 1]])
  })

  it('sorts other groups by stake', () => {
    const buckets = aggregateBy([entry({ strategy: 'A', stakeUsd: 1 }), entry({ strategy: 'B', stakeUsd: 5 })], 'strategy')
    expect(buckets.map((b) => b.key)).toEqual(['B', 'A'])
  })

  it('filters by source and time', () => {
    const list = [entry({ source: 'copy', createdAt: 100 }), entry({ source: 'autobet', createdAt: 50 })]
    expect(filterEntries(list, { source: 'copy', sinceMs: 0 })).toHaveLength(1)
    expect(filterEntries(list, { source: 'all', sinceMs: 60 })).toHaveLength(1)
  })
})
