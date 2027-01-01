import { describe, expect, it } from 'vitest'
import { formatMulti, formatNet } from './pultFormat'
import { sparkline } from './sparkline'

describe('sparkline', () => {
  it('zeichnet ohne Werte eine Mittellinie', () => {
    expect(sparkline([0], 300, 56)).toEqual({ points: '0.0,28.0 300.0,28.0', zero: 28 })
  })

  it('dünnt lange Verläufe aus und endet beim letzten Wert', () => {
    const values = Array.from({ length: 5000 }, (_, i) => -i)
    const points = sparkline(values, 300, 56).points.split(' ')
    expect(points.length).toBeLessThanOrEqual(81)
    expect(points.at(-1)).toBe('300.0,53.0')
  })
})

describe('pultFormat', () => {
  it('schreibt Beträge deutsch und ohne minus null', () => {
    expect(formatNet(-14.6, 'de')).toBe('−14,60 $')
    expect(formatNet(3.184, 'de')).toBe('+3,18 $')
    expect(formatNet(-0.001, 'de')).toBe('0,00 $')
    expect(formatMulti(12.55, 'de')).toMatch(/^12,[56]×$/)
    expect(formatMulti(318.4, 'de')).toBe('318×')
  })

  it('schreibt Beträge auf Englisch mit dem Dollar vorn', () => {
    expect(formatNet(-1414.6, 'en')).toBe('−$1,414.60')
    expect(formatNet(3.184, 'en')).toBe('+$3.18')
  })
})
