import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StakeApi } from '../api/client';
import { placeSportBetWithPolicy } from './sportsRuntime';

vi.mock('../api/client', () => ({ StakeApi: { query: vi.fn() } }));
const query = vi.mocked(StakeApi.query);
const input = { amount: 1, currency: 'usdt', outcomeIds: ['a'] };

describe('placeSportBetWithPolicy', () => {
  beforeEach(() => { query.mockReset(); });

  it('places a bet only once when the answer gets lost', async () => {
    query.mockRejectedValue(new Error('network timeout'));
    await expect(placeSportBetWithPolicy(input, { maxAttempts: 3 })).rejects.toMatchObject({ code: 'transient' });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('tries again when Stake itself asks to slow down', async () => {
    query.mockRejectedValueOnce(new Error('429 too many requests'));
    query.mockResolvedValueOnce({ data: { sportBet: { id: 'b1' } } } as never);
    await expect(placeSportBetWithPolicy(input)).resolves.toMatchObject({ bet: { id: 'b1' } });
  });

  it('keeps the original text so the engine can recognise the open slip limit', async () => {
    query.mockResolvedValue({ errors: [{ message: 'You have reached the maximum number of active sport bets' }] } as never);
    await expect(placeSportBetWithPolicy(input)).rejects.toThrow(/maximum number of active sport bets/);
  });
});
