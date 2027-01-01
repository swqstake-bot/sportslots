import { describe, expect, it } from 'vitest'
import { createBalancePollGate } from './balancePollGate'

describe('createBalancePollGate', () => {
  it('fragt jeden Takt ab, solange der WebSocket nichts geliefert hat', () => {
    const g = createBalancePollGate()
    g.pollStarted(0)
    g.pollFinished(false)
    expect(g.shouldPoll(5_000)).toBe(true)
  })

  it('fragt nur noch alle 30 Sekunden ab, wenn der WebSocket liefert', () => {
    const g = createBalancePollGate()
    g.pollStarted(0)
    g.liveEvent()
    g.pollFinished(true)
    expect(g.shouldPoll(5_000)).toBe(false)
    expect(g.shouldPoll(30_000)).toBe(true)
  })

  it('kehrt zum kurzen Takt zurück, wenn der WebSocket eine Änderung verpasst', () => {
    const g = createBalancePollGate()
    g.liveEvent()
    g.pollStarted(0)
    g.pollFinished(true)
    g.pollStarted(30_000)
    g.pollFinished(true)
    expect(g.shouldPoll(35_000)).toBe(true)
  })
})
