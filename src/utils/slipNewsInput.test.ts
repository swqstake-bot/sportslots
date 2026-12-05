import { describe, expect, it } from 'vitest';
import type { SportBet } from '../store/userStore';
import { buildNewsCheckInput, newsCheckCacheKey, NEWS_CHECK_MAX_LEGS } from './slipNewsInput';

function leg(id: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    odds: 1.5,
    status,
    outcome: { id: `o${id}`, odds: 1.5, name: `Pick ${id}` },
    market: { id: `m${id}`, name: '1x2', status: 'active' },
    fixture: { id: `f${id}`, name: `Team ${id}A - Team ${id}B`, status: 'active' },
    ...extra,
  };
}

const bet = (outcomes: unknown[]) => ({ id: 'bet1', amount: 5, currency: 'usd', outcomes } as unknown as SportBet);

describe('buildNewsCheckInput', () => {
  it('sends only open legs with their original index and no stake', () => {
    const input = buildNewsCheckInput(
      bet([
        leg('1', 'won'),
        leg('2', 'pending'),
        leg('3', 'active', {
          fixture: { id: 'f3', name: 'C - D', status: 'live', eventStatus: { homeScore: 1, awayScore: 0, matchStatus: '1st half', clock: { matchTime: '23:00' } } },
        }),
        leg('4', 'lost'),
      ]),
      new Date('2026-12-05T12:00:00Z')
    );
    expect(input.now).toBe('2026-12-05T12:00:00.000Z');
    expect(input.legs.map((l) => l.index)).toEqual([1, 2]);
    expect(input.legs[0]).toMatchObject({ fixture: 'Team 2A - Team 2B', market: '1x2', pick: 'Pick 2', odds: 1.5, live: null });
    expect(input.legs[1].live).toEqual({ score: '1-0', matchStatus: '1st half', clock: '23:00' });
    expect(JSON.stringify(input)).not.toContain('amount');
  });

  it('caps the number of legs', () => {
    const input = buildNewsCheckInput(bet(Array.from({ length: 15 }, (_, i) => leg(String(i), 'pending'))));
    expect(input.legs).toHaveLength(NEWS_CHECK_MAX_LEGS);
    expect(input.skippedLegs).toBe(15 - NEWS_CHECK_MAX_LEGS);
  });

  it('changes the cache key when a leg settles', () => {
    const a = newsCheckCacheKey(bet([leg('1', 'pending'), leg('2', 'pending')]));
    const b = newsCheckCacheKey(bet([leg('1', 'won'), leg('2', 'pending')]));
    expect(a).not.toBe(b);
  });
});
