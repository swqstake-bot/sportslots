import { afterEach, describe, expect, it, vi } from 'vitest'

const startThirdPartySession = vi.fn()
vi.mock('../stake', () => ({ startThirdPartySession: (...args) => startThirdPartySession(...args) }))
vi.mock('../../utils/apiLogger', () => ({ logApiCall: vi.fn() }))

const { startSession } = await import('./pragmatic')

const HOST = 'game.example'
const MGCKEY = 'AUTHTOKEN@abc123~stylename@rare_stake~SESSION@11111111-2222-3333-4444-555555555555~SN@73ef933d'
const jsonKey = btoa(JSON.stringify({ token: 'x', symbol: 'vswayspowzeus', platform: 'WEB', currency: 'PKR' }))
const DO_INIT = 'balance=1,000.00&index=1&counter=2&na=s&sc=5.00,10.00&l=20'

/** pages: [Teilstring der URL, Antwort-Body, finale URL]; doInit antwortet immer. */
function serve(pages) {
  const calls = []
  vi.stubGlobal('window', {
    electronAPI: {
      proxyRequest: async ({ url, body }) => {
        calls.push({ url, body })
        if (url.includes('gameService')) return { status: 200, data: DO_INIT }
        const page = pages.find(([part]) => url.includes(part))
        return page ? { status: 200, data: page[1], finalUrl: page[2] || url } : { status: 404, data: '' }
      },
    },
  })
  return calls
}

const start = (key) => {
  startThirdPartySession.mockResolvedValue({
    config: `https://${HOST}/gs2c/playGame.do?key=${encodeURIComponent(key)}&ppkv=3&stylename=rare_stake`,
  })
  return startSession('token', 'pragmatic-play-power-of-merlin-megaways', 'sol', 'pkr')
}
const loadUrl = `https://${HOST}/gs2c/game/load?ssid=1&cid=2`

describe('Pragmatic startSession: Game-URL', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('neue Shell: URL als JS-String mit \\u0026, key als Base64-JSON', async () => {
    const html =
      `<script>x={componentLaunchUrl:"https://${HOST}/gs2c/html5Game.do?jackpotid=0\\u0026extGame=1` +
      `\\u0026symbol=vswayspowzeus\\u0026lobbyUrl=https%3A%2F%2Fstake.com\\u0026mgckey=${MGCKEY}",` +
      `getSessionDataUrl:"https://${HOST}/gs2c/SingleSessionAPI/data"}</script>`
    const calls = serve([['playGame.do', html, loadUrl]])
    const session = await start(jsonKey)
    expect(session).toMatchObject({
      symbol: 'vswayspowzeus',
      mgckey: MGCKEY,
      host: HOST,
      gameServiceUrl: `https://${HOST}/gs2c/ge/v4/gameService`,
      index: '2',
      counter: '3',
    })
    expect(calls.some((c) => c.url.includes('html5Game.do'))).toBe(false)
  })

  it('Shell ohne html5Game-URL: symbol kommt aus dem Base64-key', async () => {
    serve([['playGame.do', `<i data-x="{&quot;mgckey&quot;:&quot;${MGCKEY}&quot;}">`, loadUrl]])
    expect(await start(jsonKey)).toMatchObject({ symbol: 'vswayspowzeus', mgckey: MGCKEY })
  })

  it('altes Format (token=…|symbol=…) geht weiter', async () => {
    serve([['playGame.do', `"mgckey":"${MGCKEY}"`, loadUrl]])
    expect(await start('token=x|symbol=vs20fruitsw|platform=WEB')).toMatchObject({
      symbol: 'vs20fruitsw',
      mgckey: MGCKEY,
    })
  })
})
