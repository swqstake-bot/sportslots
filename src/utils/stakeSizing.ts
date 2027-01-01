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
import { getT } from '../i18n/useT';
import { formatPercent } from '../components/Pult/pultFormat';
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
  /** Short note for the activity log (empty for fixed stakes). */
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
  const t = getT();
  const fixed = Number(s.amount) || 0;
  if (s.stakeMode === 'balancePct') {
    const pct = Math.max(0, Number(s.stakeBalancePct) || 0);
    const raw = (Math.max(0, input.balanceUsd) * pct) / 100;
    return { stakeUsd: round2(clamp(raw, s)), note: t(`${formatPercent(pct)} vom Guthaben`, `${formatPercent(pct)} of the balance`) };
  }
  if (s.stakeMode === 'kelly') {
    const cal = input.calibration;
    if (!cal || !(input.slipOdds > 1)) {
      return { stakeUsd: round2(clamp(fixed, s)), note: t('Kelly: zu wenige Ergebnisse bei diesen Quoten, deshalb der Ersatz', 'Kelly: too few results at these odds, so the fallback') };
    }
    const p = Math.min(0.99, cal.ratio / input.slipOdds);
    const f = kellyFractionOf(p, input.slipOdds);
    const share = Math.max(0, Math.min(1, Number(s.kellyFraction) || 0));
    if (f <= 0) {
      return {
        stakeUsd: round2(clamp(0, s)),
        note: t(`Kelly: kein Vorteil, ${formatPercent(cal.actualHitPct)} getroffen statt ${formatPercent(cal.impliedHitPct)}, deshalb das Minimum`, `Kelly: no edge, ${formatPercent(cal.actualHitPct)} won instead of ${formatPercent(cal.impliedHitPct)}, so the minimum`),
      };
    }
    const raw = Math.max(0, input.balanceUsd) * f * share;
    return {
      stakeUsd: round2(clamp(raw, s)),
      note: t(`Kelly: ${formatPercent(cal.actualHitPct)} getroffen statt ${formatPercent(cal.impliedHitPct)}`, `Kelly: ${formatPercent(cal.actualHitPct)} won instead of ${formatPercent(cal.impliedHitPct)}`),
    };
  }
  return { stakeUsd: fixed, note: '' };
}
