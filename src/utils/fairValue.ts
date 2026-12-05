/**
 * Fair cashout value (pure): what an open slip is worth with the bookmaker margin removed.
 *
 * For every open leg the current odds of all outcomes in its market give a no-margin probability
 * (p = (1/o) / Σ 1/o_i). The fair value of the slip is the potential payout × the product of those
 * probabilities (won legs count as 1). Comparing Stake's cashout offer with it shows how much of the
 * fair value the offer pays out (usually 80–95 %).
 */

export type FairLegStatus = 'open' | 'won' | 'lost' | 'void';

export interface FairLegInput {
  status: FairLegStatus;
  /** Odds the leg was placed at (used to take void legs out of the payout). */
  placedOdds: number;
  /** Current odds of the picked outcome. */
  currentOdds?: number;
  /** Current odds of every outcome in the market (including the picked one), when known. */
  marketOdds?: number[];
  /** Margin (in %) to assume when the full market is unknown, e.g. the median of the fixture's markets. */
  fallbackMarginPct?: number | null;
}

export interface FairLegResult {
  /** No-margin win probability of this leg (1 for won/void, 0 for lost), null when unknown. */
  probability: number | null;
  /** True when the probability comes from an assumed margin instead of the full market. */
  estimated: boolean;
}

export interface FairValueResult {
  /** Fair value in the bet's currency, null when an open leg has no usable odds. */
  fairValue: number | null;
  /** Payout if every open leg wins (void legs removed). */
  payout: number;
  legs: FairLegResult[];
  /** True when at least one open leg used an assumed margin. */
  estimated: boolean;
}

/** Margin assumed when neither the market nor the fixture tells us anything. */
export const DEFAULT_MARGIN_PCT = 5;

function validOdds(o: unknown): o is number {
  return typeof o === 'number' && Number.isFinite(o) && o > 1;
}

/** No-margin probability of `pickedOdds` within a market (proportional method). */
export function noMarginProbability(pickedOdds: number, marketOdds: number[]): number | null {
  if (!validOdds(pickedOdds)) return null;
  const valid = marketOdds.filter(validOdds);
  if (valid.length < 2) return null;
  const book = valid.reduce((acc, o) => acc + 1 / o, 0);
  if (!(book > 0)) return null;
  return Math.min(1, 1 / pickedOdds / book);
}

/** Probability from a single price with an assumed margin. */
export function probabilityWithMargin(pickedOdds: number, marginPct: number): number | null {
  if (!validOdds(pickedOdds)) return null;
  const m = Number.isFinite(marginPct) && marginPct > 0 ? marginPct : 0;
  return Math.min(1, 1 / pickedOdds / (1 + m / 100));
}

/** Median of a list (null for an empty list). */
export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function legProbability(leg: FairLegInput): FairLegResult {
  if (leg.status === 'won' || leg.status === 'void') return { probability: 1, estimated: false };
  if (leg.status === 'lost') return { probability: 0, estimated: false };
  const odds = leg.currentOdds;
  if (!validOdds(odds)) return { probability: null, estimated: false };
  if (leg.marketOdds && leg.marketOdds.length >= 2) {
    const p = noMarginProbability(odds, leg.marketOdds);
    if (p != null) return { probability: p, estimated: false };
  }
  const margin = leg.fallbackMarginPct != null && leg.fallbackMarginPct >= 0 ? leg.fallbackMarginPct : DEFAULT_MARGIN_PCT;
  return { probability: probabilityWithMargin(odds, margin), estimated: true };
}

/**
 * Fair value of a slip. `stake × slipOdds` is the payout if all legs win; void legs divide it by
 * their placed odds (Stake settles a void leg at 1.00).
 */
export function fairSlipValue(stake: number, slipOdds: number, legs: FairLegInput[]): FairValueResult {
  let payout = stake > 0 && slipOdds > 0 ? stake * slipOdds : 0;
  for (const leg of legs) {
    if (leg.status === 'void' && validOdds(leg.placedOdds)) payout /= leg.placedOdds;
  }
  const results = legs.map(legProbability);
  if (!(payout > 0) || results.some((r) => r.probability == null)) {
    return { fairValue: null, payout, legs: results, estimated: results.some((r) => r.estimated) };
  }
  const p = results.reduce((acc, r) => acc * (r.probability as number), 1);
  return { fairValue: payout * p, payout, legs: results, estimated: results.some((r) => r.estimated) };
}

/** Offer as percent of the fair value (null when either is unknown). */
export function offerPctOfFair(offer: number, fairValue: number | null): number | null {
  if (fairValue == null || !(fairValue > 0) || !(offer > 0)) return null;
  return (offer / fairValue) * 100;
}
