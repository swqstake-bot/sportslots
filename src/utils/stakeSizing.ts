/**
 * Stake sizing for AutoBet (pure).
 *
 * - fixed: the configured USD amount.
 * - balancePct: a share of the current balance.
 * - kelly: fractional Kelly with the win chance taken from your own results
 *   (Stake's implied chance × the calibration ratio of the slip's odds band). Without enough
 *   data in that band it falls back to the fixed amount.
 * Every mode except fixed is clamped to [min, max] USD.
 */
import type { CalibrationRow } from './calibration';

export type StakeMode = 'fixed' | 'balancePct' | 'kelly';

export interface StakeSizingSettings {
  amount: number;
  stakeMode: StakeMode;
  stakeBalancePct: number;
  kellyFraction: number;
  stakeMinUsd: number;
  stakeMaxUsd: number;
}

export interface StakeSizingInput {
  slipOdds: number;
  balanceUsd: number;
  /** Calibration row for the slip's odds band (null = not enough data). */
  calibration: CalibrationRow | null;
}

export interface StakeSizingResult {
  stakeUsd: number;
  /** Short English note for the activity log (empty for fixed stakes). */
  note: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, s: StakeSizingSettings): number {
  const min = Math.max(0, Number(s.stakeMinUsd) || 0);
  const maxRaw = Number(s.stakeMaxUsd) || 0;
  const max = maxRaw > 0 ? Math.max(maxRaw, min) : Number.POSITIVE_INFINITY;
  return Math.min(max, Math.max(min, n));
}

/** Kelly fraction of the bankroll for win chance p at decimal odds o (can be ≤ 0 = no edge). */
export function kellyFractionOf(p: number, odds: number): number {
  if (!(odds > 1) || !(p > 0)) return 0;
  return (p * odds - 1) / (odds - 1);
}

/** Smallest stake a mode can produce, for the balance check before a slip is built. */
export function minimumStakeUsd(s: StakeSizingSettings): number {
  if (s.stakeMode === 'fixed') return Number(s.amount) || 0;
  const min = Number(s.stakeMinUsd) || 0;
  return min > 0 ? min : Math.min(Number(s.amount) || 0, 0.01);
}

export function sizeStakeUsd(s: StakeSizingSettings, input: StakeSizingInput): StakeSizingResult {
  const fixed = Number(s.amount) || 0;
  if (s.stakeMode === 'balancePct') {
    const pct = Math.max(0, Number(s.stakeBalancePct) || 0);
    const raw = (Math.max(0, input.balanceUsd) * pct) / 100;
    return { stakeUsd: round2(clamp(raw, s)), note: `${pct}% of balance` };
  }
  if (s.stakeMode === 'kelly') {
    const cal = input.calibration;
    if (!cal || !(input.slipOdds > 1)) {
      return { stakeUsd: round2(clamp(fixed, s)), note: 'Kelly: too few results in this odds band, using fixed amount' };
    }
    const p = Math.min(0.99, cal.ratio / input.slipOdds);
    const f = kellyFractionOf(p, input.slipOdds);
    const share = Math.max(0, Math.min(1, Number(s.kellyFraction) || 0));
    if (f <= 0) {
      return {
        stakeUsd: round2(clamp(0, s)),
        note: `Kelly: no edge in band ${cal.band} (${cal.actualHitPct.toFixed(0)}% hit vs ${cal.impliedHitPct.toFixed(0)}% implied), minimum stake`,
      };
    }
    const raw = Math.max(0, input.balanceUsd) * f * share;
    return {
      stakeUsd: round2(clamp(raw, s)),
      note: `Kelly ×${share}: band ${cal.band} hits ${cal.actualHitPct.toFixed(0)}% vs ${cal.impliedHitPct.toFixed(0)}% implied`,
    };
  }
  return { stakeUsd: fixed, note: '' };
}
