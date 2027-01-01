import { describe, expect, it } from 'vitest';
import { useCopyBetStore } from '../store/copyBetStore';
import { matchCopyFilters, parseSportBet, resolveCopyStakeUsd } from './copyBetFilter';

const DEFAULT = useCopyBetStore.getState().settings;
const row = { id: '1', iid: 'sport:1', bet: { __typename: 'SportBet', id: '1', potentialMultiplier: 2, amount: 50, currency: 'usdt', user: { name: 'Anna' }, outcomes: [{ id: 'o1', fixtureName: 'A - B' }] } };

describe('copy settings', () => {
  it('matches players case-insensitively and splits lists by comma', () => {
    const parsed = parseSportBet(row as never)!;
    const settings = { ...DEFAULT, minOdds: 1, maxOdds: 10, minStakeUsd: 0, maxStakeUsd: 0 };
    expect(matchCopyFilters(parsed, { ...settings, userInclude: 'Ben, anna' }, 50, '')).toBeNull();
    expect(matchCopyFilters(parsed, { ...settings, userExclude: 'anna' }, 50, '')).toBeTruthy();
    expect(matchCopyFilters(parsed, settings, 50, 'ANNA')).toBeTruthy();
  });
  it('never stakes more than the cap in percent mode', () => {
    expect(resolveCopyStakeUsd({ ...DEFAULT, stakeMode: 'percent', copyPercent: 50, copyMaxUsd: 5 }, 1000)).toBe(5);
  });
});
