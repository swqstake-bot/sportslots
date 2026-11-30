import { describe, it, expect } from 'vitest'
import { extractBetIds, findUnrecognizedBetIds } from './forumBetIds'

const ID = 'house:537134637134'
const UUID = '7e882c81-7c1b-412d-ae0b-96ee46561eda'

describe('extractBetIds', () => {
  it.each([
    ['plain', 'house:537134637134'],
    ['upper case', 'HOUSE:537134637134'],
    ['space after colon', 'House: 537134637134'],
    ['space around colon', 'House : 537134637134'],
    ['nbsp', 'House:&nbsp;537134637134'],
    ['commas', 'house:537,134,637,134'],
    ['space and commas', 'House: 537,134,637,134'],
    ['url-encoded link', 'https://stake.com/?iid=house%3A537134637134&amp;modal=bet'],
    ['double-encoded link', 'https://x.y/?u=house%253A537134637134'],
    ['html entity decimal', 'house&#58;537134637134'],
    ['html entity hex', 'house&#x3A;537134637134'],
    ['followed by comma text', 'house:537134637134, 100x'],
    ['followed by another number', 'house:537134637134,250 USD'],
  ])('reads %s', (_label, text) => {
    expect(extractBetIds(text)).toEqual([ID])
  })

  it('reads casino uuids', () => {
    expect(extractBetIds(`casino:${UUID} Casino: ${UUID.toUpperCase()} casino%3A${UUID}`)).toEqual([`casino:${UUID}`])
  })

  it('dedupes spellings and keeps order', () => {
    expect(extractBetIds('house:111222333444 House: 537,134,637,134 house%3A537134637134')).toEqual([
      'house:111222333444',
      ID,
    ])
  })

  it('ignores prose and too short ids', () => {
    expect(extractBetIds('my house: 500000 and casino: cafe, house:12, house: 1,000')).toEqual([])
    expect(extractBetIds('')).toEqual([])
    expect(extractBetIds(null)).toEqual([])
  })
})

describe('findUnrecognizedBetIds', () => {
  it('reports id-like text that was not recognised', () => {
    expect(findUnrecognizedBetIds('house#537134637134 and house:537.134.637.134')).toEqual([
      'house#537134637134',
      'house:537.134.637.134',
    ])
  })
  it('stays silent for recognised ids, prose and scripts', () => {
    expect(
      findUnrecognizedBetIds('house:537134637134 House: 537,134,637,134 casino: best game, house: 12 <script>house=12345678</script>')
    ).toEqual([])
  })
})
