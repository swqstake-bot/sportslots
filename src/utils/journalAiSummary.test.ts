import { describe, expect, it } from 'vitest';
import type { BetJournalEntry } from './betJournal';
import { buildAnalystInput, hourBlock } from './journalAiSummary';

const NOW = new Date(2026, 11, 5, 12, 0, 0).getTime();
const DAY = 86_400_000;

function entry(i: number, over: Partial<BetJournalEntry> = {}): BetJournalEntry {
  return {
    id: String(i),
    source: 'autobet',
    createdAt: NOW - i * DAY,
    strategy: 'Smart',
    sport: 'soccer',
    legs: 2,
    totalOdds: 3,
    stakeUsd: 1,
    payoutUsd: i % 3 === 0 ? 3 : 0,
    result: i % 3 === 0 ? 'won' : 'lost',
    ...over,
  };
}

describe('buildAnalystInput', () => {
  const entries = [...Array.from({ length: 30 }, (_, i) => entry(i)), entry(99, { result: 'pending', payoutUsd: undefined })];
  const input = buildAnalystInput(entries, { periodLabel: '30 days', sourceLabel: 'AutoBet', now: NOW });

  it('carries totals, breakdowns and trend computed by the app', () => {
    expect(input.totals.bets).toBe(31);
    expect(input.totals.settled).toBe(30);
    expect(input.totals.open).toBe(1);
    expect(input.breakdowns.sport[0]).toMatchObject({ key: 'soccer', settled: 30 });
    expect(input.breakdowns.hourOfDay.length).toBeGreaterThan(0);
    expect(input.trend.last7Days.settled + input.trend.before.settled).toBe(30);
  });

  it('lists best and worst slips without overlap and without the open bet', () => {
    const best = input.bestSlips.map((s) => s.netUsd);
    const worst = input.worstSlips.map((s) => s.netUsd);
    expect(best.length).toBe(10);
    expect(worst.length).toBe(10);
    expect(Math.min(...(best as number[]))).toBeGreaterThanOrEqual(Math.max(...(worst as number[])));
    expect(input.bestSlips.some((s) => s.result === 'pending')).toBe(false);
  });

  it('splits small samples between best and worst', () => {
    const small = buildAnalystInput([entry(0), entry(1), entry(2)], { periodLabel: 'all', sourceLabel: 'All', now: NOW });
    expect(small.bestSlips.length + small.worstSlips.length).toBe(3);
  });
});

describe('hourBlock', () => {
  it('groups local hours into 4-hour blocks', () => {
    expect(hourBlock(new Date(2026, 0, 1, 0, 30).getTime())).toBe('00–04');
    expect(hourBlock(new Date(2026, 0, 1, 23, 59).getTime())).toBe('20–24');
  });
});
