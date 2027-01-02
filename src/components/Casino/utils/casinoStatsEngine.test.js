import { describe, expect, it } from 'vitest'
import {
  aggregateToStatsSnapshot,
  buildUsdSpinDelta,
  entryUsdMajors,
  pickLatestSessionBalance,
  recomputeCasinoAggregate,
} from './casinoStatsEngine'
import { getMinorFactor } from './currencyMeta'

const rates = { btc: 100000, ltc: 80, usd: 1, usdt: 1 }
const btc = (major) => Math.round(major * getMinorFactor('btc'))

describe('casinoStatsEngine non-stablecoin FX', () => {
  const bets = [
    { roundId: 'r1', currencyCode: 'btc', betAmount: btc(0.00001), winAmount: 0, addedAt: 1 },
    { roundId: 'r2', currencyCode: 'btc', betAmount: btc(0.00001), winAmount: btc(0.00005), addedAt: 2 },
  ]

  it('values BTC spins in USD when rates are present', () => {
    const agg = recomputeCasinoAggregate(bets, rates)
    expect(agg.fxMissingCount).toBe(0)
    expect(agg.fxValuatedCount).toBe(2)
    const snap = aggregateToStatsSnapshot(agg, { rates, effectiveTarget: agg.lastCurrency })
    expect(snap.totalWagered).toBe(200) // 2 × $1.00 in cents
    expect(snap.totalWon).toBe(500)
  })

  it('counts BTC spins as FX missing without rates', () => {
    const agg = recomputeCasinoAggregate(bets, {})
    expect(agg.fxMissingCount).toBe(2)
    expect(agg.totalWageredUsdMajor).toBe(0)
  })

  it('entryUsdMajors converts BTC for the chart and ignores poisoned 0 snapshots', () => {
    const r = entryUsdMajors({ ...bets[1], betUsdSnapshotMajor: 0 }, rates)
    expect(r.valued).toBe(true)
    expect(r.betUsd).toBeCloseTo(1)
    expect(r.winUsd).toBeCloseTo(5)
  })
})

describe('pickLatestSessionBalance', () => {
  const session = (currentBalance, addedAt, sessionStartAt = 0) => ({
    stats: { currentBalance },
    sessionBetsDeduped: addedAt ? [{ addedAt }] : [],
    sessionStartAt,
  })

  it('takes the balance of the most recently active session', () => {
    expect(pickLatestSessionBalance([session(500, 10), session(1234, 30), session(700, 20)])).toBe(1234)
  })

  it('skips sessions without a balance, keeps a real 0', () => {
    expect(pickLatestSessionBalance([session(0, 10), session(null, 30), undefined])).toBe(0)
  })

  it('falls back to the session start and returns null without any balance', () => {
    expect(pickLatestSessionBalance([session(500, 0, 5), session(600, 0, 9)])).toBe(600)
    expect(pickLatestSessionBalance([session(null, 10), { stats: null }])).toBeNull()
    expect(pickLatestSessionBalance(undefined)).toBeNull()
  })
})

describe('buildUsdSpinDelta', () => {
  it('keeps fractions of a cent at tiny stakes', () => {
    const delta = buildUsdSpinDelta(1, 2.3, 'usd', {})
    expect(delta.payout).toBeCloseTo(0.023, 10)
    expect(delta.profit).toBeCloseTo(0.013, 10)
  })
  it('reports nothing instead of zero when the rate is missing', () => {
    expect(buildUsdSpinDelta(20, 50, 'eur', {})).toBeNull()
  })
})
