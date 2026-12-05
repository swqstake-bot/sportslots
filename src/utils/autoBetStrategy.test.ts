import { describe, expect, it } from 'vitest'
import {
  addDailyStakeUsd,
  addToExposure,
  exposureFromBets,
  marketMarginPct,
  outcomeUnderCap,
  readDailyStakeUsd,
  riskLimitStopReason,
  sessionNetUsd,
  slipSignature,
  strategyPool,
  strategyTargetLegs,
} from './autoBetStrategy'

const cand = (fixtureId: string, outcomeId: string, odds: number, marginPct?: number) => ({ fixtureId, outcomeId, odds, marginPct })

/** 9 fixtures, one line each, odds 1.2 … 3.6. */
const nine = Array.from({ length: 9 }, (_, i) => cand(`f${i}`, `o${i}`, 1.2 + i * 0.3, 10 - i))
const range = { minOdds: 1.2, maxOdds: 3.6 }

describe('strategyPool', () => {
  it('Smart and RandomOdds keep every candidate', () => {
    expect(strategyPool('Smart', nine, 2, range)).toHaveLength(9)
    expect(strategyPool('RandomOdds', nine, 2, range)).toHaveLength(9)
  })

  it('unknown saved strategies fall back to Smart', () => {
    expect(strategyPool('Kelly', nine, 2, range)).toHaveLength(9)
  })

  it('Favorites keeps the shortest third', () => {
    const pool = strategyPool('Favorites', nine, 2, range)
    expect(pool.map((c) => c.outcomeId)).toEqual(['o0', 'o1', 'o2'])
  })

  it('Underdogs keeps the longest third', () => {
    const pool = strategyPool('Underdogs', nine, 2, range)
    expect(pool.map((c) => c.outcomeId)).toEqual(['o8', 'o7', 'o6'])
  })

  it('grows the pool until a slip has enough fixtures', () => {
    const pool = strategyPool('Favorites', nine, 5, range)
    expect(new Set(pool.map((c) => c.fixtureId)).size).toBe(5)
  })

  it('falls back to all candidates when not enough fixtures exist', () => {
    const twoFixtures = [cand('a', '1', 1.3), cand('a', '2', 1.4), cand('b', '3', 2)]
    expect(strategyPool('Favorites', twoFixtures, 3, range)).toHaveLength(3)
  })

  it('Balanced keeps prices around the middle of the range', () => {
    const pool = strategyPool('Balanced', nine, 2, range)
    const mid = Math.sqrt(1.2 * 3.6)
    for (const c of pool) expect(Math.abs(c.odds - mid)).toBeLessThan(0.7)
  })

  it('ValueHunter prefers the lowest margin', () => {
    const pool = strategyPool('ValueHunter', nine, 2, range)
    expect(pool.map((c) => c.outcomeId)).toEqual(['o8', 'o7', 'o6'])
  })
})

describe('strategyTargetLegs', () => {
  it('Conservative uses min, Aggressive uses max', () => {
    expect(strategyTargetLegs('Conservative', 2, 5)).toBe(2)
    expect(strategyTargetLegs('Aggressive', 2, 5)).toBe(5)
  })

  it('others pick between min and max', () => {
    expect(strategyTargetLegs('Smart', 2, 5, () => 0)).toBe(2)
    expect(strategyTargetLegs('Smart', 2, 5, () => 0.999)).toBe(5)
  })
})

describe('marketMarginPct', () => {
  it('computes the overround of a market', () => {
    expect(marketMarginPct([1.9, 1.9])).toBeCloseTo(5.263, 2)
  })

  it('returns null for a single price', () => {
    expect(marketMarginPct([2])).toBeNull()
  })
})

describe('exposure and dedup', () => {
  const bets = [
    { outcomes: [{ outcome: { id: 'a' } }, { outcome: { id: 'b' } }] },
    { outcomes: [{ outcome: { id: 'a' } }, { outcome: { id: 'c' } }] },
  ]

  it('collects signatures and per-outcome counts of open bets', () => {
    const { signatures, outcomeCounts } = exposureFromBets(bets)
    expect(signatures.has(slipSignature(['b', 'a']))).toBe(true)
    expect(outcomeCounts.get('a')).toBe(2)
    expect(outcomeCounts.get('c')).toBe(1)
  })

  it('caps outcomes per slip count', () => {
    const { outcomeCounts } = exposureFromBets(bets)
    expect(outcomeUnderCap(outcomeCounts, 'a', 2)).toBe(false)
    expect(outcomeUnderCap(outcomeCounts, 'c', 2)).toBe(true)
    expect(outcomeUnderCap(outcomeCounts, 'a', 0)).toBe(true)
    addToExposure(outcomeCounts, ['c'])
    expect(outcomeUnderCap(outcomeCounts, 'c', 2)).toBe(false)
  })
})

describe('session risk', () => {
  const toUsd = (amount: number, currency: string) => (currency === 'usd' ? amount : currency === 'btc' ? amount * 100000 : null)

  it('sums settled session bets only', () => {
    const finished = [
      { id: '1', amount: 10, payout: 0, currency: 'usd', status: 'settled' },
      { id: '2', amount: 0.0001, payout: 0.0003, currency: 'btc', status: 'settled' },
      { id: '3', amount: 5, payout: 50, currency: 'usd', status: 'settled' },
      { id: '4', amount: 5, payout: 5, currency: 'usd', status: 'cancelled' },
    ]
    const { netUsd, settled } = sessionNetUsd(['1', '2', '4'], finished, toUsd)
    expect(settled).toBe(2)
    expect(netUsd).toBeCloseTo(10)
  })

  it('stops on stop-loss, take-profit and stake caps', () => {
    const base = { sessionNetUsd: 0, sessionInvestedUsd: 0, dailyStakedUsd: 0, nextStakeUsd: 1 }
    expect(riskLimitStopReason({}, { ...base, sessionNetUsd: -1000 })).toBeNull()
    expect(riskLimitStopReason({ stopLossUsd: 50 }, { ...base, sessionNetUsd: -50 })).toMatch(/Stop-loss/)
    expect(riskLimitStopReason({ takeProfitUsd: 20 }, { ...base, sessionNetUsd: 25 })).toMatch(/Take-profit/)
    expect(riskLimitStopReason({ sessionMaxInvestUsd: 10 }, { ...base, sessionInvestedUsd: 10 })).toMatch(/Session stake/)
    expect(riskLimitStopReason({ sessionMaxInvestUsd: 10 }, { ...base, sessionInvestedUsd: 9 })).toBeNull()
    expect(riskLimitStopReason({ dailyStakeLimitUsd: 5 }, { ...base, dailyStakedUsd: 4.5 })).toMatch(/Daily stake/)
  })
})

describe('daily stake', () => {
  it('adds up per local day and resets on a new day', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
    const day1 = new Date(2026, 11, 5, 10)
    addDailyStakeUsd(2, day1, storage)
    addDailyStakeUsd(3, day1, storage)
    expect(readDailyStakeUsd(day1, storage)).toBe(5)
    expect(readDailyStakeUsd(new Date(2026, 11, 6, 1), storage)).toBe(0)
  })
})
