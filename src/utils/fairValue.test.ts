import { describe, expect, it } from 'vitest';
import { fairSlipValue, legProbability, median, noMarginProbability, offerPctOfFair, probabilityWithMargin } from './fairValue';

describe('noMarginProbability', () => {
  it('removes the margin proportionally', () => {
    // 1.90 / 1.90 market: book = 1.0526, each side 50 %
    expect(noMarginProbability(1.9, [1.9, 1.9])).toBeCloseTo(0.5, 6);
    // 3-way market
    const p = noMarginProbability(2.0, [2.0, 3.4, 3.8]);
    const book = 1 / 2 + 1 / 3.4 + 1 / 3.8;
    expect(p).toBeCloseTo(0.5 / book, 6);
  });

  it('needs at least two valid prices', () => {
    expect(noMarginProbability(2, [2])).toBeNull();
    expect(noMarginProbability(1, [1, 2])).toBeNull();
  });
});

describe('legProbability', () => {
  it('settled legs are certain', () => {
    expect(legProbability({ status: 'won', placedOdds: 2 }).probability).toBe(1);
    expect(legProbability({ status: 'void', placedOdds: 2 }).probability).toBe(1);
    expect(legProbability({ status: 'lost', placedOdds: 2 }).probability).toBe(0);
  });

  it('falls back to an assumed margin and marks the leg as estimated', () => {
    const r = legProbability({ status: 'open', placedOdds: 2, currentOdds: 2, fallbackMarginPct: 4 });
    expect(r.estimated).toBe(true);
    expect(r.probability).toBeCloseTo(probabilityWithMargin(2, 4) as number, 9);
  });

  it('is unknown without current odds', () => {
    expect(legProbability({ status: 'open', placedOdds: 2 }).probability).toBeNull();
  });
});

describe('fairSlipValue', () => {
  it('multiplies open leg probabilities with the payout', () => {
    const r = fairSlipValue(10, 4, [
      { status: 'won', placedOdds: 2 },
      { status: 'open', placedOdds: 2, currentOdds: 1.9, marketOdds: [1.9, 1.9] },
    ]);
    expect(r.payout).toBe(40);
    expect(r.fairValue).toBeCloseTo(20, 6);
    expect(r.estimated).toBe(false);
  });

  it('takes void legs out of the payout', () => {
    const r = fairSlipValue(10, 4, [
      { status: 'void', placedOdds: 2 },
      { status: 'open', placedOdds: 2, currentOdds: 1.9, marketOdds: [1.9, 1.9] },
    ]);
    expect(r.payout).toBe(20);
    expect(r.fairValue).toBeCloseTo(10, 6);
  });

  it('is null when an open leg has no odds', () => {
    expect(fairSlipValue(10, 4, [{ status: 'open', placedOdds: 2 }]).fairValue).toBeNull();
  });
});

describe('helpers', () => {
  it('offerPctOfFair', () => {
    expect(offerPctOfFair(87, 100)).toBeCloseTo(87);
    expect(offerPctOfFair(87, null)).toBeNull();
  });

  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
