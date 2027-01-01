import { describe, expect, it } from 'vitest';
import type { SportBet } from '../store/userStore';
import { finishedBetBucket, getOpenLegsCount } from './cashoutService';

const bet = (patch: object) => ({ id: 'b', active: false, amount: 2, payout: 0, currency: 'usdt', outcomes: [], ...patch }) as unknown as SportBet;

describe('finishedBetBucket', () => {
  it('does not count a cancelled slip as lost', () => {
    expect(finishedBetBucket(bet({ status: 'cancelled', payout: 2 }))).toBe('void');
  });
  it('separates won, lost and cashed out', () => {
    expect(finishedBetBucket(bet({ status: 'settled', payout: 9 }))).toBe('won');
    expect(finishedBetBucket(bet({ status: 'settled', outcomes: [{ status: 'lost' }] }))).toBe('lost');
    expect(finishedBetBucket(bet({ status: 'cashout', payout: 1 }))).toBe('cashout');
  });
});

describe('getOpenLegsCount', () => {
  it('counts a won leg as done while its market is still active', () => {
    expect(getOpenLegsCount(bet({ outcomes: [{ status: 'won', market: { status: 'active' } }, { status: 'pending', market: { status: 'active' } }] }))).toBe(1);
  });
});
