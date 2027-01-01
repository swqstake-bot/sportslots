import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearRun, setRunNet, setRunStop, stopRun, stopRuns, useRunInfoStore } from './runControls'

afterEach(() => {
  for (const id of ['a', 'b', 'c']) clearRun(id)
  vi.restoreAllMocks()
})

describe('runControls', () => {
  it('stoppt alle, auch wenn einer fehlschlägt, und nennt die übrigen', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const a = vi.fn()
    const c = vi.fn()
    setRunStop('a', a)
    setRunStop('b', () => { throw new Error('kaputt') })
    setRunStop('c', c)
    expect(stopRuns(['a', 'b', 'c', 'unbekannt'])).toEqual(['b', 'unbekannt'])
    expect(a).toHaveBeenCalledTimes(1)
    expect(c).toHaveBeenCalledTimes(1)
  })

  it('kennt nach clearRun weder Stopp noch Netto', () => {
    setRunStop('a', vi.fn())
    setRunNet('a', -1.234)
    expect(useRunInfoStore.getState().netUsd.a).toBe(-1.23)
    clearRun('a')
    expect(stopRun('a')).toBe(false)
    expect('a' in useRunInfoStore.getState().netUsd).toBe(false)
  })

  it('meldet keine Änderung, wenn das Netto gleich bleibt oder ungültig ist', () => {
    setRunNet('a', 2)
    const before = useRunInfoStore.getState()
    setRunNet('a', 2.001)
    expect(useRunInfoStore.getState()).toBe(before)
    setRunNet('b', Number.NaN)
    expect(useRunInfoStore.getState()).toBe(before)
  })
})
