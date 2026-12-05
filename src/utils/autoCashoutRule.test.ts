import { describe, expect, it } from 'vitest'
import { canReachTarget, meetsFairFilter, shouldAutoCashout, type AutoCashoutRule } from './autoCashoutRule'

const usdRule: AutoCashoutRule = { mode: 'usd', targetUsd: 100, targetMultiple: 3, maxOpenLegs: 0, minFairPct: 0 }
const multRule: AutoCashoutRule = { mode: 'multiple', targetUsd: 0, targetMultiple: 3, maxOpenLegs: 0, minFairPct: 0 }
const bet = { stake: 10, potentialMultiplier: 20, usdRate: 1, openLegs: 2 }

describe('canReachTarget', () => {
  it('skips bets whose maximum payout stays below the USD target', () => {
    expect(canReachTarget({ ...bet, potentialMultiplier: 5 }, usdRule)).toBe(false)
    expect(canReachTarget(bet, usdRule)).toBe(true)
  })

  it('needs an FX rate in USD mode but not in multiple mode', () => {
    expect(canReachTarget({ ...bet, usdRate: null }, usdRule)).toBe(false)
    expect(canReachTarget({ ...bet, usdRate: null }, multRule)).toBe(true)
  })

  it('respects the open-legs filter', () => {
    expect(canReachTarget(bet, { ...multRule, maxOpenLegs: 1 })).toBe(false)
    expect(canReachTarget({ ...bet, openLegs: 1 }, { ...multRule, maxOpenLegs: 1 })).toBe(true)
  })

  it('is off without a target', () => {
    expect(canReachTarget(bet, { ...usdRule, targetUsd: 0 })).toBe(false)
    expect(canReachTarget(bet, { ...multRule, targetMultiple: 1 })).toBe(false)
  })
})

describe('shouldAutoCashout', () => {
  it('USD mode compares the offer in USD', () => {
    expect(shouldAutoCashout({ ...bet, usdRate: 2, cashoutValue: 49 }, usdRule)).toBe(false)
    expect(shouldAutoCashout({ ...bet, usdRate: 2, cashoutValue: 50 }, usdRule)).toBe(true)
  })

  it('multiple mode compares the offer with the stake', () => {
    expect(shouldAutoCashout({ ...bet, cashoutValue: 29 }, multRule)).toBe(false)
    expect(shouldAutoCashout({ ...bet, cashoutValue: 30 }, multRule)).toBe(true)
  })

  it('never cashes out without an offer', () => {
    expect(shouldAutoCashout({ ...bet, cashoutValue: 0 }, multRule)).toBe(false)
  })
})

describe('meetsFairFilter', () => {
  it('passes everything when off', () => {
    expect(meetsFairFilter(null, { minFairPct: 0 })).toBe(true)
  })

  it('needs a known fair value at or above the minimum', () => {
    expect(meetsFairFilter(89.9, { minFairPct: 90 })).toBe(false)
    expect(meetsFairFilter(90, { minFairPct: 90 })).toBe(true)
    expect(meetsFairFilter(null, { minFairPct: 90 })).toBe(false)
  })
})
