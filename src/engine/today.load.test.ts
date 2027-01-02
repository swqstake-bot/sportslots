import { beforeEach, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
})

beforeEach(() => {
  store.clear()
  vi.resetModules()
})

it('drops the hunt results of 1.0.362 once and keeps a copy', async () => {
  const old = { '2027-01-02': { hunter: { net: 91, wagered: 95 }, slots: { net: -2, wagered: 9 } } }
  store.set('pult-days', JSON.stringify(old))
  expect((await import('./today')).useDaysStore.getState().days).toEqual({ '2027-01-02': { slots: { net: -2, wagered: 9 } } })
  expect(JSON.parse(store.get('pult-days-1.0.362')!)).toEqual(old)

  store.set('pult-days', JSON.stringify(old))
  vi.resetModules()
  expect((await import('./today')).useDaysStore.getState().days).toEqual(old)
})
