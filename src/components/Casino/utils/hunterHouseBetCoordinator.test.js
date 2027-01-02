import { beforeEach, expect, it, vi } from 'vitest'
import { buildUsdSpinDelta } from './casinoStatsEngine'
import { toMinor } from './formatAmount'

const bus = vi.hoisted(() => ({ listeners: new Set() }))
vi.mock('./betShareIdRegistry', () => ({
  betShareIdRegistry: {
    ensureListening: () => {},
    releaseListening: () => {},
    register: () => {},
    subscribeHouseBets: (fn) => {
      bus.listeners.add(fn)
      return () => bus.listeners.delete(fn)
    },
  },
}))
vi.mock('./challengeHubBetIdPatch', () => ({ patchHubFeedEntryFromHouseBet: () => {}, patchHubFeedRunFromHouseBet: () => {} }))

import { attachHunterHouseBetCoordinator } from './hunterHouseBetCoordinator'

const RATES = { eur: 1.17, xrp: 2.1, usdc: 1, usd: 1, sol: 140 }
const ref = (current) => ({ current })

beforeEach(() => {
  vi.useFakeTimers()
  bus.listeners.clear()
})

/** Spielt Spins durch und meldet danach die Abrechnung von Stake in der Währung des Kontos. */
async function play(multis, { source, target, betMinor = 20, withIds = false, bookedMultis = multis }) {
  let extraUsd = 0
  const pending = ref({})
  const refs = {
    pendingHouseBetMatchRef: pending, houseBetEventQueueRef: ref([]), houseBetWorkerScheduledRef: ref(false),
    houseBetRetryBufferRef: ref([]), scheduleHouseBetWorkerRef: ref(null),
    activeRunsRef: ref({ r1: { id: 'r1', status: 'running', slotSlug: 'provider-slot', runCurrency: target } }),
    activeRunsUiDirtyRef: ref(false), runBestMultiSyncRef: ref({}), houseBetDeferredUiTimersRef: ref(new Map()),
    bestMultiBySlotRef: ref({}), setActiveRuns: () => {}, setBestMultiBySlotRef: ref(() => {}),
    applyHouseBetKpiWinDeltaRef: ref((_run, deltaMinor, currency) => {
      extraUsd += buildUsdSpinDelta(0, deltaMinor, currency, RATES).payout
    }),
  }
  const detach = attachHunterHouseBetCoordinator({
    accessToken: 'x', log: () => {}, refs, shouldPersistOverallBetId: () => false,
    loadBestBetIdMap: () => ({}), persistBestBetIdMap: () => {}, persistBestMultiMap: () => {},
  })
  const stakeMajor = ((betMinor / 100) * RATES[target]) / RATES[source]
  let bookedUsd = 0
  let paidUsd = 0
  for (const [i, multi] of multis.entries()) {
    const booked = betMinor * bookedMultis[i]
    bookedUsd += (booked / 100) * RATES[target]
    paidUsd += ((betMinor * multi) / 100) * RATES[target]
    ;(pending.current.r1 ||= []).push({
      runId: 'r1', slug: 'provider-slot', storageSlug: 'provider-slot', providerBetId: withIds ? String(1000 + i) : null,
      currency: target, betAmountMajor: betMinor / 100, betAmountMinor: betMinor, at: Date.now(), multi: bookedMultis[i],
      spinSeq: i + 1, feedEntryId: `r1:${i + 1}`, bookedWinMinor: booked,
    })
    const event = {
      gameSlug: 'provider-slot', currency: source, betId: withIds ? String(1000 + i) : `house-${i}`, iid: `house:${i}`,
      amount: stakeMajor, amountMajor: stakeMajor, payout: stakeMajor * multi, payoutMajor: stakeMajor * multi,
      payoutMinor: toMinor(stakeMajor * multi, source), payoutMultiplier: multi, receivedAt: new Date().toISOString(),
    }
    for (const listener of bus.listeners) listener(event)
    await vi.advanceTimersByTimeAsync(700)
  }
  detach()
  return { bookedUsd, paidUsd, totalUsd: bookedUsd + extraUsd }
}

const SPINS = [0, 0.8, 0, 2.5, 0, 0, 1.2, 0, 10, 0.5, 0, 3]

it.each([['xrp', 'eur'], ['usdc', 'eur'], ['eur', 'eur']])('counts every win once: account %s, game %s', async (source, target) => {
  const { paidUsd, totalUsd } = await play(SPINS, { source, target })
  expect(totalUsd).toBeCloseTo(paidUsd, 6)
})

it.each([['xrp', 'eur', 20], ['sol', 'usd', 1]])('counts every win once with the same bet id: account %s, game %s', async (source, target, betMinor) => {
  const { paidUsd, totalUsd } = await play(SPINS, { source, target, betMinor, withIds: true })
  expect(totalUsd).toBeCloseTo(paidUsd, 6)
})

it('adds a win the slot did not report, once the bet id matches', async () => {
  const booked = SPINS.map((multi) => (multi === 10 ? 0 : multi))
  const { paidUsd, totalUsd } = await play(SPINS, { source: 'xrp', target: 'eur', withIds: true, bookedMultis: booked })
  expect(totalUsd).toBeCloseTo(paidUsd, 6)
})
