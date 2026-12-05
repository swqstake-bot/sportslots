import { describe, expect, it } from 'vitest';
import type { BetJournalEntry } from './betJournal';
import { calibrationFor, calibrationRows, CALIBRATION_MIN_SLIPS } from './calibration';
import { kellyFractionOf, minimumStakeUsd, sizeStakeUsd, type StakeSizingSettings } from './stakeSizing';

let seq = 0;
function entry(totalOdds: number, result: BetJournalEntry['result'], extra: Partial<BetJournalEntry> = {}): BetJournalEntry {
  seq += 1;
  return { id: String(seq), source: 'autobet', createdAt: 0, legs: 2, totalOdds, result, ...extra };
}

function slips(n: number, wins: number, odds: number): BetJournalEntry[] {
  return Array.from({ length: n }, (_, i) => entry(odds, i < wins ? 'won' : 'lost'));
}

describe('calibrationRows', () => {
  it('compares actual wins with the wins the odds imply', () => {
    const rows = calibrationRows(slips(40, 25, 3));
    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.band).toBe('2 – 5');
    expect(r.slips).toBe(40);
    expect(r.expectedWins).toBeCloseTo(40 / 3, 6);
    expect(r.actualHitPct).toBeCloseTo(62.5);
    expect(r.ratio).toBeGreaterThan(1);
    expect(r.significant).toBe(true);
    expect(r.usable).toBe(true);
  });

  it('ignores cash-outs, voids, open and shield slips', () => {
    const rows = calibrationRows([
      entry(3, 'cashout'),
      entry(3, 'void'),
      entry(3, 'pending'),
      entry(3, 'won', { shield: true }),
    ]);
    expect(rows).toHaveLength(0);
  });

  it('shrinks small samples towards 1', () => {
    const r = calibrationRows(slips(3, 3, 3))[0];
    expect(r.ratio).toBeLessThan(1.3);
    expect(r.usable).toBe(false);
  });

  it('calibrationFor needs enough slips', () => {
    const rows = calibrationRows([...slips(CALIBRATION_MIN_SLIPS, 10, 3), ...slips(5, 1, 1.5)]);
    expect(calibrationFor(rows, 2.5)?.band).toBe('2 – 5');
    expect(calibrationFor(rows, 1.5)).toBeNull();
  });
});

const base: StakeSizingSettings = {
  amount: 2,
  stakeMode: 'fixed',
  stakeBalancePct: 1,
  kellyFraction: 0.25,
  stakeMinUsd: 0.5,
  stakeMaxUsd: 10,
};

describe('sizeStakeUsd', () => {
  it('fixed uses the amount unchanged', () => {
    expect(sizeStakeUsd(base, { slipOdds: 3, balanceUsd: 1000, calibration: null }).stakeUsd).toBe(2);
  });

  it('balancePct takes a share of the balance within min/max', () => {
    const s = { ...base, stakeMode: 'balancePct' as const };
    expect(sizeStakeUsd(s, { slipOdds: 3, balanceUsd: 500, calibration: null }).stakeUsd).toBe(5);
    expect(sizeStakeUsd(s, { slipOdds: 3, balanceUsd: 5000, calibration: null }).stakeUsd).toBe(10);
    expect(sizeStakeUsd(s, { slipOdds: 3, balanceUsd: 10, calibration: null }).stakeUsd).toBe(0.5);
  });

  it('kelly falls back to the fixed amount without data', () => {
    const s = { ...base, stakeMode: 'kelly' as const };
    const r = sizeStakeUsd(s, { slipOdds: 3, balanceUsd: 1000, calibration: null });
    expect(r.stakeUsd).toBe(2);
    expect(r.note).toMatch(/too few/);
  });

  it('kelly sizes from the calibrated win chance', () => {
    const s = { ...base, stakeMode: 'kelly' as const, stakeMaxUsd: 1000 };
    const cal = calibrationRows(slips(60, 30, 3))[0];
    const p = cal.ratio / 3;
    const expected = 1000 * kellyFractionOf(p, 3) * 0.25;
    expect(sizeStakeUsd(s, { slipOdds: 3, balanceUsd: 1000, calibration: cal }).stakeUsd).toBeCloseTo(expected, 2);
  });

  it('kelly uses the minimum stake when there is no edge', () => {
    const s = { ...base, stakeMode: 'kelly' as const };
    const cal = calibrationRows(slips(60, 10, 3))[0];
    const r = sizeStakeUsd(s, { slipOdds: 3, balanceUsd: 1000, calibration: cal });
    expect(r.stakeUsd).toBe(0.5);
    expect(r.note).toMatch(/no edge/);
  });

  it('kellyFractionOf and minimumStakeUsd', () => {
    expect(kellyFractionOf(0.5, 3)).toBeCloseTo(0.25);
    expect(kellyFractionOf(0.2, 3)).toBeLessThan(0);
    expect(minimumStakeUsd(base)).toBe(2);
    expect(minimumStakeUsd({ ...base, stakeMode: 'kelly' })).toBe(0.5);
  });
});
