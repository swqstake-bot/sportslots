import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../stake', () => ({ startThirdPartySession: vi.fn() }))
vi.mock('../../utils/apiLogger', () => ({ logApiCall: vi.fn() }))

const { placeBet } = await import('./pragmatic')
const { parseBetResponse } = await import('../../utils/parseBetResponse')

// Antworten aus der Power-of-Merlin-Demo (Reel-Daten gekürzt).
const BG_OPEN = 'g={bg:{ask:"0",bgid:"0",bgt:"69",ch_k:"n,y",ch_v:"0,1",end:"0",rw:"0.00"}}'
const BG_END = 'g={bg:{bgid:"0",bgt:"69",ch_h:"0~1",ch_k:"n,y",ch_v:"0,1",end:"1",rw:"0.00"}}'
const offer = (fs) => `tw=0.00&trail=try~4;fs~${fs}&balance=99.00&na=b&bw=1&w=0.00&${BG_OPEN}`
// Auslösender Spin mit 4 Scattern (Symbol 1) auf dem Hauptfeld.
const TRIGGER = offer(10).replace('g={', 'g={base:{s:"1,8,1,1,9,1",sa:"1,1"},main:{s:"14,10,14,1,8,1,1,9,1",sa:"4,11"},')
const started = (fs) => `tw=0.00&fsmul=1&trail=fs~${fs}&balance=99.00&fsmax=${fs}&na=s&fswin=0.00&fs=1&fsres=0.00&${BG_END}`
const LOST = `tw=0.00&trail=fs~0&balance=99.00&na=s&${BG_END}`

let sent
function serve(replies) {
  sent = []
  const queue = [...replies]
  vi.stubGlobal('window', {
    electronAPI: {
      proxyRequest: async ({ body }) => {
        const req = Object.fromEntries(new URLSearchParams(body))
        sent.push(req)
        const data = `${queue.shift()}&index=${req.index}&counter=${Number(req.counter) + 1}`
        return { status: 200, data }
      },
    },
  })
}

const session = (symbol = 'vswayspowzeus') => ({
  symbol,
  mgckey: 'X',
  gameServiceUrl: 'https://game.example/gs2c/ge/v4/gameService',
  index: '2',
  counter: '3',
  lines: 20,
  betLevels: [100],
  targetCurrency: 'eur',
})
const spin = (target, symbol, extra) =>
  placeBet({ ...session(symbol), ...extra }, 100, false, false, { fsGambleTarget: target, skipContinueOnBonus: true })
const picks = () => sent.filter((r) => r.action === 'doBonus').map((r) => r.ind)

describe('Power of Merlin: Freispiel-Gamble', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('gambelt bis 30 und meldet dann den Bonus', async () => {
    serve([TRIGGER, offer(14), offer(18), offer(22), offer(26), started(30)])
    const { data, session: next } = await spin(30)
    expect(picks()).toEqual(['1', '1', '1', '1', '1'])
    expect(data._pragmatic.fsGamble).toEqual({ from: 10, freeSpins: 30, lost: false })
    expect(parseBetResponse(data, 100)).toMatchObject({ shouldStopOnBonus: true, scatterCount: 4 })
    expect(sent.map((r) => [r.index, r.counter])).toEqual(
      [2, 3, 4, 5, 6, 7].map((i) => [String(i), String(2 * i - 1)])
    )
    expect(next).toMatchObject({ index: '8', counter: '15', na: 's' })
  })

  it('nimmt die Freispiele, sobald das Ziel erreicht ist', async () => {
    serve([offer(10), offer(14), offer(18), started(18)])
    const { data } = await spin(18)
    expect(picks()).toEqual(['1', '1', '0'])
    expect(data._pragmatic.fsGamble).toEqual({ from: 10, freeSpins: 18, lost: false })
    expect(parseBetResponse(data, 100).shouldStopOnBonus).toBe(true)
  })

  it('verlorener Gamble ist kein Bonus, der Bot dreht weiter', async () => {
    serve([offer(10), offer(14), LOST])
    const { data } = await spin(30)
    expect(picks()).toEqual(['1', '1'])
    expect(data._pragmatic.fsGamble).toEqual({ from: 10, freeSpins: 14, lost: true })
    const parsed = parseBetResponse(data, 100)
    expect(parsed.isBonus).toBe(false)
    expect(parsed.shouldStopOnBonus).toBe(false)
    expect(parsed.winAmount).toBe(0)
  })

  it.each([[undefined], [0], [99]])('ohne gültiges Ziel (%s) werden 10 Freispiele genommen', async (target) => {
    serve([offer(10), started(10)])
    const { data } = await spin(target)
    expect(picks()).toEqual(['0'])
    expect(data._pragmatic.fsGamble).toBeUndefined()
    expect(parseBetResponse(data, 100).shouldStopOnBonus).toBe(true)
  })

  it('andere Pragmatic-Slots werden nie gegambelt', async () => {
    serve([offer(10), started(10)])
    await spin(30, 'vs20fruitsw')
    expect(picks()).toEqual(['0'])
  })
})

describe('Pragmatic: Bonus-Erkennung', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['Power of Merlin', 'rs_iw=0.10&rs=tmb&rs_p=0&rs_c=1&rs_m=1'],
    ['Sweet Bonanza', 'tmb=1,11~3,11&rs=t&tmb_win=0.25&rs_p=0&rs_c=1&rs_m=1'],
    ['Sugar Rush', 'rs_p=0&rs_c=1&rs_m=1'],
    ['Big Bass (Geldsymbole)', 'mo=0,0,50,0&mo_t=r,r,v,r'],
  ])('normaler Gewinn ist kein Bonus: %s', async (_name, extra) => {
    serve([
      `tw=0.10&balance=99.00&na=s&${extra}&w=0.10`,
      'tw=0.10&balance=99.00&na=c&rs_t=1&w=0.00',
      'balance=99.10&na=s',
    ])
    const { data } = await spin(30)
    expect(sent.map((r) => r.action)).toEqual(['doSpin', 'doSpin', 'doCollect'])
    expect(parseBetResponse(data, 100)).toMatchObject({ isBonus: false, shouldStopOnBonus: false, winAmount: 10 })
  })

  it('stoppt vor frisch ausgelösten Freispielen, auch wenn der Spin gewonnen hat', async () => {
    serve(['tw=3.00&fsmul=1&balance=99.00&fsmax=15&na=s&fs=1&w=3.00'])
    const { data, session: next } = await spin(0, 'vs20olympgate')
    expect(sent).toHaveLength(1)
    expect(parseBetResponse(data, 100).shouldStopOnBonus).toBe(true)
    expect(next.inFreeSpins).toBe(true)
  })
})
