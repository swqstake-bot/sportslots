import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../stake', () => ({ startThirdPartySession: vi.fn() }))
vi.mock('../../utils/apiLogger', () => ({ logApiCall: vi.fn() }))

const { placeBet } = await import('./pragmatic')
const { parseBetResponse } = await import('../../utils/parseBetResponse')

// Antworten aus der Power-of-Merlin-Demo (Reel-Daten gekürzt).
const BG_OPEN = 'g={bg:{ask:"0",bgid:"0",bgt:"69",ch_k:"n,y",ch_v:"0,1",end:"0",rw:"0.00"}}'
const BG_END = 'g={bg:{bgid:"0",bgt:"69",ch_h:"0~1",ch_k:"n,y",ch_v:"0,1",end:"1",rw:"0.00"}}'
const offer = (fs) => `tw=0.00&trail=try~4;fs~${fs}&balance=99.00&na=b&bw=1&w=0.00&${BG_OPEN}`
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
const spin = (target, symbol) =>
  placeBet(session(symbol), 100, false, false, target == null ? undefined : { fsGambleTarget: target })
const picks = () => sent.filter((r) => r.action === 'doBonus').map((r) => r.ind)

describe('Power of Merlin: Freispiel-Gamble', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('gambelt bis 30 und meldet dann den Bonus', async () => {
    serve([offer(10), offer(14), offer(18), offer(22), offer(26), started(30)])
    const { data, session: next } = await spin(30)
    expect(picks()).toEqual(['1', '1', '1', '1', '1'])
    expect(data._pragmatic.fsGamble).toEqual({ from: 10, freeSpins: 30, lost: false })
    expect(parseBetResponse(data, 100).shouldStopOnBonus).toBe(true)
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
