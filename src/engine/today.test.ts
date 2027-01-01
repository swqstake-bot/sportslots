import { beforeEach, describe, expect, it } from 'vitest'
import { dayKey, endRun, trackRun, useDaysStore } from './today'

const day1 = new Date(2027, 0, 1, 23, 50).getTime()
const day2 = new Date(2027, 0, 2, 0, 10).getTime()
const slots = (at: number) => useDaysStore.getState().days[dayKey(at)]?.slots

describe('trackRun', () => {
  beforeEach(() => {
    endRun('slot-a')
    useDaysStore.setState({ days: {} })
  })

  it('adds only what changed since the last report', () => {
    trackRun('slot-a', -1, 2, day1)
    trackRun('slot-a', -1, 2, day1)
    trackRun('slot-a', 3, 4, day1)
    expect(slots(day1)).toEqual({ net: 3, wagered: 4 })
  })

  it('keeps a corrected win right', () => {
    trackRun('slot-a', -2, 2, day1)
    trackRun('slot-a', 8, 2, day1)
    expect(slots(day1)).toEqual({ net: 8, wagered: 2 })
  })

  it('splits a run over midnight', () => {
    trackRun('slot-a', -5, 10, day1)
    trackRun('slot-a', -3, 12, day2)
    expect(slots(day1)?.net).toBe(-5)
    expect(slots(day2)).toEqual({ net: 2, wagered: 2 })
  })

  it('counts the next run from zero, with or without a reset in between', () => {
    trackRun('slot-a', -5, 10, day1)
    trackRun('slot-a', null, null, day1)
    trackRun('slot-a', -1, 1, day1)
    expect(slots(day1)?.net).toBe(-6)
    trackRun('slot-a', -0.2, 0.2, day1)
    expect(slots(day1)?.net).toBeCloseTo(-6.2)
  })

  it('ignores runs it does not know and values that are not numbers', () => {
    trackRun('something', 5, 5, day1)
    trackRun('slot-a', Number.NaN, 5, day1)
    expect(useDaysStore.getState().days).toEqual({})
  })
})
