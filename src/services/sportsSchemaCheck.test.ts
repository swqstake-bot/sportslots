import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/client', () => ({ StakeApi: { query: vi.fn() } }))

import { isSchemaErrorMessage } from './sportsSchemaCheck'

describe('isSchemaErrorMessage', () => {
  it('detects Stake schema changes', () => {
    expect(isSchemaErrorMessage('Cannot query field "liveWidgetUrl" on type "SportFixture".')).toBe(true)
    expect(isSchemaErrorMessage('Unknown argument "isAcp" on field "Query.info".')).toBe(true)
  })

  it('ignores network and auth errors', () => {
    expect(isSchemaErrorMessage('Request failed: ECONNRESET')).toBe(false)
    expect(isSchemaErrorMessage('error.unauthorized')).toBe(false)
  })
})
