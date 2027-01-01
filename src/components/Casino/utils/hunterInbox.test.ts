import { describe, expect, it } from 'vitest'
import { receiveHunts, sendToHunt, type PromotionHunt } from './hunterInbox'

const hunt = (promoSource: string): PromotionHunt => ({ promoSource, minBetUsd: 0.1, games: [] })

describe('hunterInbox', () => {
  it('hält Aufträge fest, bis die Jagd geöffnet ist, und gibt jeden genau einmal weiter', () => {
    const got: string[] = []
    sendToHunt(hunt('a'))
    sendToHunt(hunt('b'))
    const stop = receiveHunts((h) => got.push(h.promoSource))
    sendToHunt(hunt('c'))
    stop()
    sendToHunt(hunt('d'))
    expect(got).toEqual(['a', 'b', 'c'])
    receiveHunts((h) => got.push(h.promoSource))()
    expect(got).toEqual(['a', 'b', 'c', 'd'])
  })
})
