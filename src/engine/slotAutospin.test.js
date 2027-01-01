import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rotate: [] }))
vi.mock('../components/Casino/utils/parseBetResponse', () => ({
  parseBetResponse: (d, bet) => {
    const bonus = String(d.w).startsWith('B')
    return {
      winAmount: bonus ? bet * 50 : Math.round(bet * d.w),
      isBonus: bonus,
      scatterCount: bonus ? Number(d.w.slice(1)) : null,
      currencyCode: 'usd',
      roundId: 'r' + d.i,
      betAmount: bet,
    }
  },
}))
vi.mock('../components/Casino/utils/slotSpinSamples', () => ({
  saveSlotSpinSample: vi.fn(),
  saveBonusSpinSample: vi.fn(),
  saveUndetectedHighWinSample: vi.fn(),
}))
vi.mock('../components/Casino/utils/notifications', () => ({ notifyBonusHit: vi.fn() }))
vi.mock('../components/Casino/utils/apiLogger', () => ({
  logApiCall: vi.fn(),
  saveBonusLog: vi.fn(),
  isSaveBonusLogsEnabled: () => false,
}))
vi.mock('../components/Casino/utils/stakeRgsSeedRotate', async (orig) => ({
  ...(await orig()),
  rotateStakeRgsSeedAndRefreshSession: async (o) => {
    h.rotate.push(o.clientSeed)
    return { ok: true, session: { id: 'rotated', seq: 1 } }
  },
}))

import { runSlotAutospin } from './slotAutospin'

const SETTINGS = {
  autospinCount: 10, autospinDelayMs: 0, autospinStopOnBonus: true, autospinMinScatter: 0,
  autospinStopOnMulti: false, autospinStopMultiOnlyAt010Usd: false, autospinStopMultiplier: 10,
  autospinStopOnWin: false, autospinStopOnLoss: false, autospinStopOnStreak: false,
  autospinStopStreakCount: 3, autospinStopStreakType: 'loss', sessionRefreshSpins: 0,
  autospinStopOnProfit: false, autospinStopProfitValue: 0, autospinStopOnNetLoss: false, autospinStopLossValue: 0,
  autospinStopOnMinutes: false, autospinStopMinutes: 0, seedChangeAfterSpins: 0, seedChangeOnMultiplier: 0,
  seedChangeAfterWins: 0, seedChangeAfterLosses: 0, seedChangeAfterWinStreak: 0, seedChangeAfterLossStreak: 0,
  seedResetOnLoss: false, rgsClientSeed: '', extraBet: false, fsGambleTarget: 0,
}

/** Startet einen Lauf gegen einen Provider, der die Multis der Reihe nach liefert. */
async function play(wins, settings = {}, extra = {}) {
  const log = { bets: [], sessions: 0, messages: [], bonus: null, stopBets: 0, spins: [] }
  let cancelled = false
  let current = true
  const provider = {
    startSession: async () => ({ id: 's' + ++log.sessions, seq: 1 }),
    placeBet: async (session, bet, _extra, _x, opts) => {
      const i = log.bets.length
      log.bets.push({ session: session.id, bet, opts })
      await extra.onBet?.(i, { cancel: () => (cancelled = true), replace: () => (current = false) })
      return { data: { w: wins[i % wins.length], i }, nextSeq: i + 2 }
    },
  }
  const noop = () => {}
  const result = await runSlotAutospin({
    provider, providerId: 'hacksaw', slot: { slug: 'hacksaw-test', name: 'Test', providerId: 'hacksaw' },
    accessToken: 't', sourceCurrency: 'usd', targetCurrency: 'usd', session: { id: 's0', seq: 1 }, bet: 20,
    settings: { ...SETTINGS, ...settings }, baseline: { wageredUsd: 0, wonUsd: 0 }, startedAt: Date.now(),
    isStakeEngine: false, fsGambleSupported: false, toUsdMajor: (v) => v / 100, hasFullSamples: () => true,
    isCancelled: () => cancelled || !current, isCurrentRun: () => current, requestCancel: () => (cancelled = true),
    on: {
      session: noop, liveSession: noop, stats: noop, progress: noop, warning: noop, logRefresh: noop,
      spin: (p) => log.spins.push(p), stopBet: () => log.stopBets++, message: (m) => log.messages.push(m), bonus: (b) => (log.bonus = b),
    },
    ...extra.run,
  })
  return { ...log, result, last: log.messages.at(-1) || '' }
}

beforeEach(() => { h.rotate.length = 0 })

describe('runSlotAutospin', () => {
  it('spielt genau die gewünschte Zahl Spins mit festem Einsatz', async () => {
    const r = await play([0, 2])
    expect(r.bets).toHaveLength(10)
    expect(new Set(r.bets.map((b) => b.bet))).toEqual(new Set([20]))
    expect(r.result.spinsDone).toBe(10)
  })

  it('stoppt beim Bonus, zählt dessen Gewinn nicht und meldet ihn', async () => {
    const r = await play([0, 0, 'B3', 0])
    expect(r.bets).toHaveLength(3)
    expect(r.spins.at(-1)).toMatchObject({ stoppedBonus: true, winAmount: 0, rawWinAmount: 1000 })
    expect(r.bonus).toMatchObject({ slotSlug: 'hacksaw-test', scatterCount: 3 })
  })

  it('läuft bei zu wenigen Scattern weiter', async () => {
    expect((await play([0, 'B2', 0, 'B3'], { autospinMinScatter: 3 })).bets).toHaveLength(4)
  })

  it.each([
    ['Gewinn', [0, 2], { autospinStopOnWin: true }, 2, 'win after'],
    ['Verlust', [2, 0], { autospinStopOnLoss: true }, 2, 'loss after'],
    ['Ziel-Multi', [0, 12], { autospinStopOnMulti: true }, 2, '12.0x'],
    ['Serie', [0], { autospinStopOnStreak: true }, 3, '3x loss streak'],
    ['Verlustgrenze', [0], { autospinStopOnNetLoss: true, autospinStopLossValue: 1 }, 5, 'loss limit'],
    ['Gewinngrenze', [3], { autospinStopOnProfit: true, autospinStopProfitValue: 1 }, 3, 'profit reached'],
  ])('stoppt bei %s', async (_n, wins, settings, bets, text) => {
    const r = await play(wins, settings)
    expect(r.bets).toHaveLength(bets)
    expect(r.last).toContain(text)
    expect(r.stopBets).toBe(1)
  })

  it('rechnet Verluste aus der laufenden Session mit', async () => {
    const r = await play([0], { autospinStopOnNetLoss: true, autospinStopLossValue: 1 }, { run: { baseline: { wageredUsd: 0.6, wonUsd: 0 } } })
    expect(r.bets).toHaveLength(2)
  })

  it('dreht nach Stopp oder Ersatz durch einen neuen Lauf nicht weiter', async () => {
    expect((await play([0], { autospinCount: 0 }, { onBet: (i, c) => i === 3 && c.cancel() })).bets).toHaveLength(4)
    expect((await play([0], { autospinCount: 0 }, { onBet: (i, c) => i === 3 && c.replace() })).bets).toHaveLength(4)
  })

  it('bricht bei einem Fehler ab und nennt die Zahl der Spins', async () => {
    const r = await play([0], {}, { onBet: (i) => { if (i === 2) throw new Error('kaputt') } })
    expect(r.bets).toHaveLength(3)
    expect(r.last).toBe('kaputt (after 2 spins)')
  })

  it('erneuert die Session nach X Spins', async () => {
    const r = await play([0], { sessionRefreshSpins: 4 })
    expect(r.sessions).toBe(2)
    expect(r.bets[4].session).toBe('s1')
  })

  it('wechselt den Seed nur bei Stake-Engine-Slots', async () => {
    await play([0], { seedChangeAfterSpins: 4, rgsClientSeed: 'abcd' })
    expect(h.rotate).toEqual([])
    await play([0], { seedChangeAfterSpins: 4, rgsClientSeed: 'abcd' }, { run: { isStakeEngine: true } })
    expect(h.rotate).toEqual(['abcd', 'abcd'])
  })

  it('spielt mit Verlust-Limit keinen Spin, solange der Wechselkurs fehlt', async () => {
    const noRate = { toUsdMajor: () => null }
    const blind = await play([0], { autospinStopOnNetLoss: true, autospinStopLossValue: 5 }, { run: noRate })
    expect(blind.bets).toHaveLength(0)
    expect(blind.last).toMatch(/exchange rate/)
    const free = await play([0], {}, { run: noRate })
    expect(free.bets).toHaveLength(10)
  })
})
