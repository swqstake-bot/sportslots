import { describe, expect, it } from 'vitest';
import { normalizeSportsPromotions, portableTextToPlain } from './sportsPromotions';

const block = (text: string, extra: Record<string, unknown> = {}) => ({ _type: 'block', children: [{ _type: 'span', text }], ...extra });
const NOW = Date.parse('2026-12-05T12:00:00Z');

describe('portableTextToPlain', () => {
  it('flattens blocks, list items, headings and tables', () => {
    const text = portableTextToPlain([
      block('Place a bet on any match.'),
      block('Tournaments', { style: 'h2' }),
      block('Premier League', { listItem: 'bullet' }),
      { _type: 'table', rows: [{ cells: ['Sport', 'Markets'] }, { cells: ['Soccer', '1X2, BTTS'] }] },
      { _type: 'image' },
      block('   '),
    ]);
    expect(text).toBe('Place a bet on any match.\n## Tournaments\n- Premier League\nSport | Markets\nSoccer | 1X2, BTTS');
  });

  it('returns an empty string for missing content', () => {
    expect(portableTextToPlain(undefined)).toBe('');
    expect(portableTextToPlain([null, 5])).toBe('');
  });
});

describe('normalizeSportsPromotions', () => {
  const base = {
    title: '90th Minute Payouts',
    summary: 'Leading at 90 minutes = paid.',
    hidden: false,
    isDisplayed: true,
    categories: ['sports'],
    overview: [block('Place a bet in the 1x2 market.')],
    termsAndConditions: [block('Minimum Stake: $5 USD', { listItem: 'bullet' })],
  };

  it('keeps visible running promotions and builds text and link', () => {
    const [p] = normalizeSportsPromotions(
      [{ ...base, slug: '90th-minute-payouts', dateRange: { start: '2026-08-25T00:00:00Z', end: '2027-06-10T00:00:00Z' } }],
      NOW
    );
    expect(p.slug).toBe('90th-minute-payouts');
    expect(p.category).toBe('sports');
    expect(p.upcoming).toBe(false);
    expect(p.url).toBe('https://stake.com/en/promotions/promotion/90th-minute-payouts');
    expect(p.overviewText).toBe('Place a bet in the 1x2 market.');
    expect(p.termsText).toBe('- Minimum Stake: $5 USD');
    expect(p.textHash).toBeTruthy();
  });

  it('drops hidden, not displayed, ended and far-future promotions; keeps soon-starting ones as upcoming', () => {
    const list = normalizeSportsPromotions(
      [
        { ...base, slug: 'hidden', hidden: true, dateRange: { end: '2027-01-01T00:00:00Z' } },
        { ...base, slug: 'not-shown', isDisplayed: false, dateRange: { end: '2027-01-01T00:00:00Z' } },
        { ...base, slug: 'ended', dateRange: { end: '2026-12-01T00:00:00Z' } },
        { ...base, slug: 'later', dateRange: { start: '2026-12-20T00:00:00Z', end: '2027-01-01T00:00:00Z' } },
        { ...base, slug: 'soon', dateRange: { start: '2026-12-06T00:00:00Z', end: '2027-01-01T00:00:00Z' } },
        { ...base, slug: 'no-start', categories: ['esports'], dateRange: { end: '2027-01-01T00:00:00Z' } },
        { ...base, slug: 'no-start', dateRange: { end: '2027-01-01T00:00:00Z' } },
      ],
      NOW
    );
    expect(list.map((p) => p.slug)).toEqual(['soon', 'no-start']);
    expect(list[0].upcoming).toBe(true);
    expect(list[1].category).toBe('esports');
  });

  it('changes the hash when the text changes', () => {
    const a = normalizeSportsPromotions([{ ...base, slug: 'a', dateRange: {} }], NOW)[0];
    const b = normalizeSportsPromotions([{ ...base, slug: 'a', dateRange: {}, termsAndConditions: [block('Minimum Stake: $10 USD')] }], NOW)[0];
    expect(a.textHash).not.toBe(b.textHash);
  });
});
