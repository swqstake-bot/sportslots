import { describe, expect, it } from 'vitest'
import { isHacksawCdnPlayTarget } from '../../../../../electron/hacksawProxyTarget'

describe('isHacksawCdnPlayTarget', () => {
  it.each([
    'https://d2fguzp3744ol6.cloudfront.net/api/play/authenticate',
    'https://d1oa92ndvzdrfz.cloudfront.net/api/play/bet',
  ])('erlaubt die Hacksaw Play-API: %s', (url) => {
    expect(isHacksawCdnPlayTarget(url)).toBe(true)
  })

  it.each([
    'https://dabcdef1234567.cloudfront.net/file.js',
    'https://cloudfront.net.evil.com/api/play/bet',
    'https://evil.com/api/play/bet',
    'http://d2fguzp3744ol6.cloudfront.net/api/play/bet',
  ])('lehnt andere Ziele ab: %s', (url) => {
    expect(isHacksawCdnPlayTarget(url)).toBe(false)
  })
})
