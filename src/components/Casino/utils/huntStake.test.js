import { describe, expect, it } from 'vitest'
import { convertMinorAmount, stakeForSlot } from './huntStake'

describe('stakeForSlot', () => {
  it('spielt nie mehr als gewählt', () => {
    expect(stakeForSlot([20, 40, 60], 50)).toEqual({ stake: 40 })
    expect(stakeForSlot([20, 40, 60], 40)).toEqual({ stake: 40 })
  })
  it('meldet einen zu hohen Mindesteinsatz', () => {
    expect(stakeForSlot([40, 20], 10)).toEqual({ tooHigh: 20 })
  })
  it('nimmt ohne Auswahl die kleinste Stufe', () => {
    expect(stakeForSlot([40, 20], null)).toEqual({ stake: 20 })
    expect(stakeForSlot([], null)).toEqual({ tooHigh: 0 })
  })
  it('lässt den Einsatz stehen, wenn der Anbieter keine Stufen nennt', () => {
    expect(stakeForSlot(undefined, 50)).toEqual({ stake: 50 })
  })
})

describe('convertMinorAmount', () => {
  const rates = { eur: 1.25, jpy: 0.0125 }
  it('rechnet über den Dollarkurs und rundet ab', () => {
    expect(convertMinorAmount(20, 'eur', 'eur', {})).toBe(20)
    expect(convertMinorAmount(20, 'eur', 'usd', rates)).toBe(25)
    expect(convertMinorAmount(100, 'jpy', 'eur', rates)).toBe(100)
  })
  it('erfindet ohne Kurs keinen Betrag', () => {
    expect(convertMinorAmount(20, 'eur', 'usd', {})).toBeNull()
    expect(convertMinorAmount(20, 'usd', 'eur', {})).toBeNull()
  })
})
