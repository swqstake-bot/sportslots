import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../stake', () => ({ startThirdPartySession: vi.fn() }))
vi.mock('../../utils/apiLogger', () => ({ logApiCall: vi.fn() }))

const { placeBet } = await import('./hacksaw')
const { parseBetResponse } = await import('../../utils/parseBetResponse')
const { findRunningRunsForHouseBet } = await import('../../utils/hunterHouseBetCoordinator')

// Antwortformat aus der Hacksaw-Demo (Le Gift Grabber, Le Cowboy): Die Abschluss-Antwort nach
// win_presentation_complete hat keine Events, awa läuft über Pick und Freispiele weiter.
const ev = (etn, wa, awa) => ({ etn, wa: String(wa), awa: String(awa) })
const reply = (roundId, status, events, balance, possibleActions = []) => ({
  round: { roundId, status, possibleActions, events },
  statusCode: 0,
  statusMessage: '',
  accountBalance: { currencyCode: 'USD', balance: String(balance) },
})
const pending = (roundId) => ({ ...reply(roundId, 'wfwpc', [], 0), statusCode: 1, statusMessage: 'General error' })

function serve(replies) {
  const queue = [...replies]
  vi.stubGlobal('window', {
    electronAPI: {
      proxyRequest: async () => {
        const next = queue.shift()
        if (next instanceof Error) throw next
        return { status: 200, data: JSON.stringify(next) }
      },
    },
  })
}

const session = { sessionUuid: 's', seq: 2, apiBase: 'https://x.cloudfront.net/api/play' }
const spin = async (bet = 10) => {
  const { data } = await placeBet(session, bet, false, false, { slotSlug: 'hacksaw-le-gift-grabber', playThroughBonus: true })
  return parseBetResponse(data, bet)
}

describe('Hacksaw: Rundengewinn', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('Leerspin bleibt 0, auch wenn das Guthaben durch einen anderen Slot steigt', async () => {
    serve([
      reply('1', 'completed', [ev('reveal', 0, 0)], 5000),
      reply('2', 'completed', [ev('reveal', 0, 0)], 5000 - 10 + 17107),
    ])
    expect((await spin()).winAmount).toBe(0)
    const parsed = await spin()
    expect(parsed.winAmount).toBe(0)
    expect(parsed.multiplier).toBeUndefined()
  })

  it('nimmt den Gewinn aus der Antwort vor dem Abschluss, nicht aus dem Guthaben', async () => {
    serve([
      reply('3', 'wfwpc', [ev('reveal', 3, 3), ev('collapse', 1, 4)], 4990),
      reply('3', 'completed', [], 4994 + 17107),
    ])
    expect(await spin()).toMatchObject({ winAmount: 4, multiplier: 0.4 })
  })

  it('zählt Pick und Freispiele zusammen', async () => {
    serve([
      reply('4', 'started', [ev('reveal', 60, 60), ev('pick', 0, 60)], 4990, ['play', 'gamble']),
      reply('4', 'wfwpc', [ev('feature_enter', 0, 60), ev('fs_reveal', 8080, 8140), ev('feature_exit', 0, 8140)], 4990),
      reply('4', 'completed', [], 13130),
    ])
    expect((await spin()).winAmount).toBe(8140)
  })

  it('behält den Gewinn einer eigenen Runde, die nach einem Abbruch fortgesetzt wird', async () => {
    serve([
      reply('5', 'wfwpc', [ev('reveal', 5000, 5000)], 4990),
      new Error('socket hang up'),
      pending('5'),
      reply('5', 'completed', [], 9990),
    ])
    await expect(spin()).rejects.toThrow('socket hang up')
    expect((await spin()).winAmount).toBe(5000)
  })

  it('wertet eine fremde offene Runde nicht mit dem eigenen Einsatz', async () => {
    serve([
      pending('6'),
      reply('6', 'wfwpc', [ev('fs_reveal', 90000, 90000)], 0),
      reply('6', 'completed', [], 95000),
    ])
    expect((await spin()).winAmount).toBe(0)
  })
})

describe('houseBets → Challenge-Lauf', () => {
  const active = { a: { id: 'a', status: 'running', slotSlug: 'hacksaw-le-gift-grabber', runCurrency: 'usd' } }

  it.each([
    ['hacksaw-le-gift-grabber', 1],
    ['pragmatic-play-power-of-merlin-megaways', 0],
    ['', 0],
  ])('Slug „%s“ trifft %i Läufe', (slug, count) => {
    expect(findRunningRunsForHouseBet(active, slug, 'usd')).toHaveLength(count)
  })
})
