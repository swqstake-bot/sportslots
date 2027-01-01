import { describe, expect, it } from 'vitest'
import { pickBetLevelAtMost, resolveSessionBet, stepBetLevel, withBetLevel } from './slotBetAmountConfig'

describe('resolveSessionBet', () => {
  it('behält den bisherigen Einsatz, wenn die Session das Level kennt', () => {
    expect(resolveSessionBet({ levels: [10, 20, 40, 1000, 1200], current: 20 })).toBe(20)
  })

  it('rundet nur auf echte Session-Levels', () => {
    expect(resolveSessionBet({ levels: [10, 25, 50], current: 20 })).toBe(25)
    expect(resolveSessionBet({ levels: [], current: 20 })).toBe(20)
    expect(resolveSessionBet({ levels: undefined, current: 20 })).toBe(20)
  })

  it('nimmt die Mindesteinsatz-Vorgabe, wenn eine da ist', () => {
    expect(resolveSessionBet({ levels: [10, 20, 40], current: 20, minPick: 40 })).toBe(40)
  })
})

describe('withBetLevel', () => {
  it('ergänzt einen fehlenden Einsatz sortiert und lässt bekannte Levels unverändert', () => {
    expect(withBetLevel([1100, 2200], 20)).toEqual([20, 1100, 2200])
    const levels = [10, 20]
    expect(withBetLevel(levels, 20)).toBe(levels)
    expect(withBetLevel(levels, 0)).toBe(levels)
  })
})

describe('pickBetLevelAtMost', () => {
  const cents = (level) => level / 100

  it('nimmt das größte Level bis zum Betrag, sonst das kleinste', () => {
    expect(pickBetLevelAtMost([40, 10, 20], 0.2, cents)).toBe(20)
    expect(pickBetLevelAtMost([40, 10, 20], 0.3, cents)).toBe(20)
    expect(pickBetLevelAtMost([20, 40], 0.02, cents)).toBe(20)
  })

  it('bleibt ohne Wechselkurs beim kleinsten Level', () => {
    expect(pickBetLevelAtMost([10, 20, 8800], 1, () => null)).toBe(10)
  })
})

describe('stepBetLevel', () => {
  it('geht ein echtes Level weiter und bleibt an den Enden stehen', () => {
    expect(stepBetLevel([10, 20, 40], 20, 1)).toBe(40)
    expect(stepBetLevel([10, 20, 40], 20, -1)).toBe(10)
    expect(stepBetLevel([10, 20, 40], 40, 1)).toBe(40)
    expect(stepBetLevel([10, 20, 40], 10, -1)).toBe(10)
    expect(stepBetLevel([10, 20, 40], 25, -1)).toBe(20)
  })
})
