import { expect, it } from 'vitest';
import { hasStakeRate } from './stakeRate';

it('only allows a dollar stake when the currency can be converted', () => {
  expect(hasStakeRate('usdc')).toBe(true);
  expect(hasStakeRate('gold')).toBe(true);
  expect(hasStakeRate('btc', { btc: 61_000 })).toBe(true);
  expect(hasStakeRate('btc', {})).toBe(false);
  expect(hasStakeRate('btc', { btc: 0 })).toBe(false);
});
