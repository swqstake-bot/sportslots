import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import {
  resolveStakeEngineExtraBetMode,
  parseStakeEngineGameModes,
  placeBet,
} from './stakeEngine'
import { getEffectiveBetAmount } from '../../constants/bet'

describe('resolveStakeEngineExtraBetMode', () => {
  it('Pop Up Atlas ohne gameModes → pulltab 3×', () => {
    expect(resolveStakeEngineExtraBetMode([], 'swaqstudios-pop-up-atlas')).toEqual({ mode: 'pulltab', costMultiplier: 3 })
    expect(resolveStakeEngineExtraBetMode([], 'swaqstudios-popup-atlas')).toEqual({ mode: 'pulltab', costMultiplier: 3 })
  })

  it('weitere Swaq-Spiele', () => {
    expect(resolveStakeEngineExtraBetMode([], 'swaqstudios-hushbough')).toEqual({ mode: 'threadcall', costMultiplier: 3 })
    expect(resolveStakeEngineExtraBetMode([], 'swaqstudios-arkaforge')).toEqual({ mode: 'feature', costMultiplier: 20 })
    expect(resolveStakeEngineExtraBetMode([], 'swaqstudios-dead-after-dark')).toEqual({ mode: 'EXTRA_PLAY', costMultiplier: 3 })
  })

  it('nimmt Modus und Kosten aus config.gameModes (Array und Map)', () => {
    const arr = parseStakeEngineGameModes({
      gameModes: [
        { mode: 'base', costMultiplier: 1 },
        { mode: 'pulltab', costMultiplier: 3 },
        { mode: 'voyage', costMultiplier: 100 },
      ],
    })
    expect(resolveStakeEngineExtraBetMode(arr, 'swaqstudios-pop-up-atlas')).toEqual({ mode: 'pulltab', costMultiplier: 3 })
    const map = parseStakeEngineGameModes({ gameModes: { BASE: { costMultiplier: 1 }, EXTRA_PLAY: { costMultiplier: 3 }, RISING: { costMultiplier: 100 } } })
    expect(resolveStakeEngineExtraBetMode(map, 'some-other-studio-game')).toEqual({ mode: 'EXTRA_PLAY', costMultiplier: 3 })
  })

  it('Bonus-Buys werden nie als Extra Bet genommen', () => {
    const modes = parseStakeEngineGameModes({ gameModes: [{ mode: 'base', cost: 1 }, { mode: 'voyage', cost: 100 }, { mode: 'grand', cost: 300 }] })
    expect(resolveStakeEngineExtraBetMode(modes, 'unknown-studio-slot')).toBeNull()
  })

  it('Paperclip Lazy Santa: SUPER ist Super-Bonus-Buy, nie Extra Bet', () => {
    const withAnte = parseStakeEngineGameModes({ gameModes: [{ mode: 'BASE' }, { mode: 'ANTE' }, { mode: 'BONUS' }, { mode: 'SUPER' }] })
    expect(resolveStakeEngineExtraBetMode(withAnte, 'paperclip-lazy-santa')).toEqual({ mode: 'ANTE', costMultiplier: null })
    const noAnte = parseStakeEngineGameModes({ gameModes: ['BASE', 'BONUS', 'SUPER'] })
    expect(resolveStakeEngineExtraBetMode(noAnte, 'paperclip-lazy-santa')).toEqual({ mode: 'ANTE', costMultiplier: 3 })
    expect(resolveStakeEngineExtraBetMode(noAnte, 'unknown-studio-slot')).toBeNull()
  })

  it('Ante-Name mit Bonus-Buy-Kosten wird übersprungen', () => {
    const modes = parseStakeEngineGameModes({ gameModes: [{ mode: 'ante', cost: 3 }, { mode: 'superante', cost: 200 }] })
    expect(resolveStakeEngineExtraBetMode(modes, 'x')).toEqual({ mode: 'ante', costMultiplier: 3 })
  })

  it('bestehende Fälle bleiben', () => {
    expect(resolveStakeEngineExtraBetMode([], 'axisframegaming-luxury-chad')).toEqual({ mode: 'ante2', costMultiplier: 15 })
    expect(resolveStakeEngineExtraBetMode([], 'paperclip-foo')).toEqual({ mode: 'ANTE', costMultiplier: 3 })
    expect(resolveStakeEngineExtraBetMode([], 'meta-gaming-foo')).toEqual({ mode: 'ante', costMultiplier: 3 })
    expect(resolveStakeEngineExtraBetMode([{ mode: 'ante', cost: 2 }, { mode: 'ante2', cost: 15 }], 'x')).toEqual({ mode: 'ante2', costMultiplier: 15 })
  })
})

describe('getEffectiveBetAmount mit Session', () => {
  it('Pop Up Atlas Extra = 3× Basis', () => {
    expect(getEffectiveBetAmount(2, true, 'swaqstudios-pop-up-atlas', { supportsExtraBet: true, extraBetMultiplier: 3 })).toBe(6)
  })
  it('kein Extra-Modus → normaler Einsatz statt 5×', () => {
    expect(getEffectiveBetAmount(2, true, 'unknown-engine-slot', { supportsExtraBet: false, extraBetMultiplier: 1 })).toBe(2)
  })
})

function mockRgs(calls) {
  return vi.fn(async (url, init) => {
    let body = JSON.parse(init.body)
    let target = url
    if (body && typeof body.body === 'string' && body.url) {
      target = body.url
      body = JSON.parse(body.body)
    }
    calls.push({ url: target, body })
    const json = target.includes('/wallet/play')
      ? { balance: { amount: 10_000_000, currency: 'USD' }, round: { betID: 1, amount: body.amount, payoutMultiplier: 0, active: false, state: [] } }
      : { balance: { amount: 10_000_000, currency: 'USD' } }
    return { ok: true, status: 200, json: async () => json, text: async () => JSON.stringify(json) }
  })
}

const baseSession = {
  sessionID: 's1',
  rgsUrl: 'https://rgs.example.com',
  currencyCode: 'USD',
  amountMathCurrency: 'usd',
  betLevelsRaw: [10_000, 20_000, 100_000, 200_000, 1_000_000],
  gameModes: [],
  playMode: 'base',
}

describe('placeBet Extra Bet (Stake Engine)', () => {
  beforeEach(() => vi.stubGlobal('window', {})) // node-Umgebung: kein window → rgsPost nimmt fetch
  afterEach(() => vi.unstubAllGlobals())

  it('Pop Up Atlas: mode pulltab mit Basisbetrag', async () => {
    const calls = []
    vi.stubGlobal('fetch', mockRgs(calls))
    const session = { ...baseSession, slotSlug: 'swaqstudios-pop-up-atlas', extraBetMode: 'pulltab', extraBetMultiplier: 3, supportsExtraBet: true }
    const res = await placeBet(session, 2, true, false, { slotSlug: session.slotSlug })
    const play = calls.find((c) => c.url.includes('/wallet/play'))
    expect(play.body.mode).toBe('pulltab')
    expect(play.body.amount).toBe(20_000) // 0,02 USD Basis, RGS bucht 3×
    expect(res.data._stakeEngine.extraBetIgnored).toBe(false)
  })

  it('alte Session ohne extraBetMode: Swaq-Tabelle greift trotzdem', async () => {
    const calls = []
    vi.stubGlobal('fetch', mockRgs(calls))
    const session = { ...baseSession, slotSlug: 'swaqstudios-pop-up-atlas' }
    await placeBet(session, 2, true, false, { slotSlug: session.slotSlug })
    const play = calls.find((c) => c.url.includes('/wallet/play'))
    expect(play.body).toMatchObject({ mode: 'pulltab', amount: 20_000 })
  })

  it('unbekannter Slot: normaler BASE-Spin statt 5× Einsatz', async () => {
    const calls = []
    vi.stubGlobal('fetch', mockRgs(calls))
    const session = { ...baseSession, slotSlug: 'unknown-engine-slot', supportsExtraBet: false, extraBetMultiplier: 1 }
    const res = await placeBet(session, 2, true, false, { slotSlug: session.slotSlug })
    const play = calls.find((c) => c.url.includes('/wallet/play'))
    expect(String(play.body.mode).toLowerCase()).toBe('base')
    expect(play.body.amount).toBe(20_000)
    expect(res.data._stakeEngine.extraBetIgnored).toBe(true)
  })
})
