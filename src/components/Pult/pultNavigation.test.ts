import { describe, expect, it } from 'vitest'
import { PULT_AREAS, areaOfDestination, locatePult, type PultLocation } from './pultNavigation'

const at = (patch: Partial<PultLocation>): PultLocation => ({ view: 'casino', casinoMode: 'play', hubTab: 'casino', sportsTab: 'settings', ...patch })

describe('pultNavigation', () => {
  it('findet jeden Reiter über sein eigenes Ziel wieder', () => {
    for (const area of PULT_AREAS) {
      for (const tab of area.tabs) {
        const { view, casinoMode, hubTab, sportsTab } = tab.destination
        const found = locatePult(at({ view, ...(casinoMode ? { casinoMode } : {}), ...(hubTab ? { hubTab } : {}), ...(sportsTab ? { sportsTab } : {}) }))
        expect(`${found.area.id}/${found.tab.id}`).toBe(`${area.id}/${tab.id}`)
      }
    }
  })

  it('trennt Guthaben-Regeln (Casino) von der Challenge-Jagd', () => {
    expect(areaOfDestination({ view: 'casino', casinoMode: 'challengeHub', hubTab: 'autorun' })).toBe('casino')
    expect(areaOfDestination({ view: 'casino', casinoMode: 'challengeHub', hubTab: 'casino' })).toBe('jagd')
    expect(areaOfDestination({ view: 'casino', casinoMode: 'promotions', promotionsTab: 'telegram' })).toBe('jagd')
    expect(areaOfDestination({ view: 'sports', sportsTab: 'copy' })).toBe('sport')
  })
})
