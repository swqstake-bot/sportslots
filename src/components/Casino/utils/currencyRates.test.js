import { describe, expect, it } from 'vitest'
import {
  hasMarketRates,
  mergeCurrencyRates,
  parseBaseRates,
  ratesRetryDelayMs,
  withCurrencyPegs,
} from './currencyRates'

describe('currencyRates', () => {
  it('parses baseRates and drops invalid rows', () => {
    expect(
      parseBaseRates([
        { currency: 'BTC', baseRate: 61199.51 },
        { currency: 'eth', baseRate: '1713.5' },
        { currency: 'bad', baseRate: 0 },
        { currency: '', baseRate: 1 },
      ])
    ).toEqual({ btc: 61199.51, eth: 1713.5 })
    expect(parseBaseRates(undefined)).toEqual({})
  })

  it('treats a pegs-only map as no market rates', () => {
    expect(hasMarketRates(withCurrencyPegs({}))).toBe(false)
    expect(hasMarketRates(null)).toBe(false)
    expect(hasMarketRates(withCurrencyPegs({ btc: 1 }))).toBe(true)
  })

  it('forces GC/SC to 1:1 and fills missing USD pegs', () => {
    expect(withCurrencyPegs({ gold: 0.0001, usdt: 0.99 })).toMatchObject({ gold: 1, sweeps: 1, usd: 1, usdt: 0.99 })
  })

  it('merges maps: later wins, pegs-only and missing maps never override', () => {
    const merged = mergeCurrencyRates({ btc: 1, ltc: 2 }, undefined, { btc: 3 }, withCurrencyPegs({}))
    expect(merged).toMatchObject({ btc: 3, ltc: 2, usd: 1 })
  })

  it('retries after 15 s first and backs off to 2 min', () => {
    expect(ratesRetryDelayMs(0)).toBe(15_000)
    expect(ratesRetryDelayMs(2)).toBe(30_000)
    expect(ratesRetryDelayMs(99)).toBe(120_000)
  })
})
