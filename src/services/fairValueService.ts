/**
 * Loads current market prices for the open legs of a bet and computes its fair (no-margin) value.
 * Fixture markets are cached briefly so several bets on the same game share one request.
 */
import { create } from 'zustand';
import type { SportBet, SportBetOutcome } from '../store/userStore';
import { fetchFixtureMarketsSnapshot, type SportGroupPreview, type SportMarketPreview } from '../utils/fixtureMarkets';
import { marketMarginPct } from '../utils/autoBetStrategy';
import { fairSlipValue, median, offerPctOfFair, type FairLegInput, type FairLegStatus } from '../utils/fairValue';
import { getCashoutValue, getEffectiveOdds } from './cashoutService';

const MARKET_CACHE_MS = 45_000;

interface CachedFixture {
  at: number;
  promise: Promise<SportGroupPreview[] | null>;
}

const fixtureCache = new Map<string, CachedFixture>();

function loadFixtureGroups(slug: string): Promise<SportGroupPreview[] | null> {
  const now = Date.now();
  const hit = fixtureCache.get(slug);
  if (hit && now - hit.at < MARKET_CACHE_MS) return hit.promise;
  const promise = fetchFixtureMarketsSnapshot(slug)
    .then((r) => r.groups)
    .catch(() => null);
  fixtureCache.set(slug, { at: now, promise });
  if (fixtureCache.size > 300) {
    for (const [key, value] of fixtureCache) if (now - value.at >= MARKET_CACHE_MS) fixtureCache.delete(key);
  }
  return promise;
}

function allMarkets(groups: SportGroupPreview[]): SportMarketPreview[] {
  return groups.flatMap((g) => g.templates.flatMap((t) => t.markets));
}

export function legStatusOf(o: SportBetOutcome): FairLegStatus {
  const s = String(o?.status ?? '').toLowerCase();
  if (s === 'won' || s === 'win') return 'won';
  if (s === 'lost' || s === 'loss') return 'lost';
  if (s.includes('void') || s.includes('cancel') || s.includes('refund')) return 'void';
  return 'open';
}

export interface BetFairValue {
  betId: string;
  /** Fair value in the bet's currency (null = could not be computed). */
  fairValue: number | null;
  /** Stake's cashout offer used for the comparison (bet currency). */
  offer: number;
  /** Offer as % of fair value. */
  pctOfFair: number | null;
  estimated: boolean;
  /** No-margin win probability per leg (same order as bet.outcomes). */
  legProbabilities: Array<number | null>;
  at: number;
}

interface FairValueState {
  byBet: Record<string, BetFairValue>;
  put: (v: BetFairValue) => void;
}

/** Last computed fair values, shown in the bet list without loading markets again. */
export const useFairValueStore = create<FairValueState>()((set) => ({
  byBet: {},
  put: (v) => set((s) => ({ byBet: { ...s.byBet, [v.betId]: v } })),
}));

/**
 * Computes the fair value of an open bet. `offer` defaults to the bet's current cashout value.
 * Returns null fairValue when a leg's fixture or prices cannot be loaded.
 */
export async function computeBetFairValue(bet: SportBet, offer = getCashoutValue(bet)): Promise<BetFairValue> {
  const outcomes = bet.outcomes ?? [];
  const legs: FairLegInput[] = await Promise.all(
    outcomes.map(async (o): Promise<FairLegInput> => {
      const status = legStatusOf(o);
      const placedOdds = Number(o?.odds) || Number(o?.outcome?.odds) || 0;
      if (status !== 'open') return { status, placedOdds };
      const leg: FairLegInput = { status, placedOdds, currentOdds: Number(o?.outcome?.odds) || undefined };
      const slug = o?.fixture?.slug;
      if (!slug) return leg;
      const groups = await loadFixtureGroups(slug);
      if (!groups) return leg;
      const markets = allMarkets(groups);
      const market = markets.find((m) => m.id === o?.market?.id);
      if (market) {
        const picked = market.outcomes.find((x) => x.id === o?.outcome?.id);
        if (picked && picked.odds > 1) leg.currentOdds = picked.odds;
        leg.marketOdds = market.outcomes.map((x) => x.odds).filter((x) => x > 1);
      }
      leg.fallbackMarginPct = median(
        markets.map((m) => marketMarginPct(m.outcomes.map((x) => x.odds))).filter((x): x is number => x != null && x >= 0)
      );
      return leg;
    })
  );
  const result = fairSlipValue(Number(bet.amount) || 0, getEffectiveOdds(bet), legs);
  const value: BetFairValue = {
    betId: bet.id,
    fairValue: result.fairValue,
    offer,
    pctOfFair: offerPctOfFair(offer, result.fairValue),
    estimated: result.estimated,
    legProbabilities: result.legs.map((l) => l.probability),
    at: Date.now(),
  };
  useFairValueStore.getState().put(value);
  return value;
}
