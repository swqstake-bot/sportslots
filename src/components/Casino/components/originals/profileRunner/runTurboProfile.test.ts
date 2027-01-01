import { beforeEach, describe, expect, it, vi } from 'vitest'
import { placeOriginalsBet } from '../engine/placeOriginalsBet'
import { isSequential } from '../engine/turboConfig'
import { runTurboProfile } from './runTurboProfile'

vi.mock('../engine/placeOriginalsBet', () => ({ placeOriginalsBet: vi.fn() }))
vi.mock('../scriptEngine/scriptHouseBetIdBridge', () => ({ createScriptHouseBetIdBridge: () => ({ registerPending: () => {}, linkBetApiId: () => {}, dispose: () => {} }) }))
const place = vi.mocked(placeOriginalsBet)
const turbo = { fireIntervalMs: 1, maxInFlight: 3 }
const signal = () => ({ cancelled: false, paused: false })

describe('runTurboProfile', () => {
  beforeEach(() => { place.mockReset() })

  it('ends when every bet fails, for example with an empty balance', async () => {
    place.mockRejectedValue(new Error('insufficient balance'))
    await runTurboProfile({ game: 'dice', betSize: 0.01 }, 'usdc', {}, signal() as never, turbo)
    expect(place.mock.calls.length).toBeLessThan(20)
  })

  it('plays nothing without a rate for the currency', async () => {
    await runTurboProfile({ game: 'dice', betSize: 0.01, numberOfBets: 3 }, 'btc', {}, signal() as never, turbo, {})
    expect(place).not.toHaveBeenCalled()
  })

  it('places exactly the requested number of bets', async () => {
    place.mockResolvedValue({ betApi: { id: 'x', payoutMultiplier: 0, amount: 0.01, payout: 0 }, payout: 0, wageredMajor: 0.01 } as never)
    await runTurboProfile({ game: 'dice', betSize: 0.01, numberOfBets: 5 }, 'usdc', {}, signal() as never, turbo)
    expect(place).toHaveBeenCalledTimes(5)
  })
})

describe('isSequential', () => {
  it('keeps turbo off when the next bet depends on the last result', () => {
    expect(isSequential({ strategyPreset: 'martingale' } as never)).toBe(true)
    expect(isSequential({ isStopOnLossStreak: true } as never)).toBe(true)
    expect(isSequential({ strategyPreset: 'flat' } as never)).toBe(false)
  })
})
