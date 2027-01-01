import { getT } from '../i18n/useT';
import { formatNet, formatUsd } from '../components/Pult/pultFormat';
/**
 * Pure AutoBet helpers: strategy behaviour, exposure/dedup bookkeeping and session risk limits.
 * Kept free of React/stores so the rules can be unit-tested.
 */

/** Strategies offered in the AutoBet dropdown (others may still exist in saved profiles → treated as Smart). */
export const AUTO_BET_UI_STRATEGIES = [
  'Smart',
  'Conservative',
  'Aggressive',
  'Balanced',
  'Favorites',
  'Underdogs',
  'ValueHunter',
  'RandomOdds',
] as const;

export type AutoBetUiStrategy = (typeof AUTO_BET_UI_STRATEGIES)[number];

export const STRATEGY_DESCRIPTIONS: Record<AutoBetUiStrategy, string> = {
  Smart: 'Random fixtures and lines inside your odds range, next kickoffs first.',
  Conservative: 'Shortest prices (lowest third of your odds range) and always Min legs.',
  Aggressive: 'Longest prices (highest third of your odds range) and always Max legs.',
  Balanced: 'Prices around the middle of your odds range.',
  Favorites: 'Shortest prices only (lowest third of the candidates), random legs.',
  Underdogs: 'Longest prices only (highest third of the candidates), random legs.',
  ValueHunter: 'Markets with the lowest bookmaker margin (best payout ratio).',
  RandomOdds: 'Fully random order of all candidates in your odds range.',
};

export interface StrategyCandidate {
  fixtureId: string;
  outcomeId: string;
  odds: number;
  /** Bookmaker margin of the outcome's market in percent (sum of 1/odds − 1). */
  marginPct?: number;
}

/** Share of the candidates a focused strategy keeps. */
export const STRATEGY_POOL_SHARE = 1 / 3;

function isUiStrategy(s: string): s is AutoBetUiStrategy {
  return (AUTO_BET_UI_STRATEGIES as readonly string[]).includes(s);
}

/** Market margin in percent from all its prices; null when it cannot be computed. */
export function marketMarginPct(odds: Array<number | null | undefined>): number | null {
  const valid = odds.filter((o): o is number => typeof o === 'number' && Number.isFinite(o) && o > 1);
  if (valid.length < 2) return null;
  const book = valid.reduce((acc, o) => acc + 1 / o, 0);
  return (book - 1) * 100;
}

function uniqueFixtures<T extends StrategyCandidate>(list: T[]): number {
  return new Set(list.map((c) => c.fixtureId)).size;
}

/**
 * Takes the best-scored candidates (lower score = better) until both the pool share and
 * enough distinct fixtures for a slip are reached. Falls back to all candidates.
 */
function takeBest<T extends StrategyCandidate>(candidates: T[], score: (c: T) => number, minFixtures: number): T[] {
  if (candidates.length === 0) return candidates;
  const sorted = [...candidates].sort((a, b) => score(a) - score(b));
  const wanted = Math.max(1, Math.ceil(sorted.length * STRATEGY_POOL_SHARE));
  const pool: T[] = [];
  const fixtures = new Set<string>();
  for (const c of sorted) {
    if (pool.length >= wanted && fixtures.size >= minFixtures) break;
    pool.push(c);
    fixtures.add(c.fixtureId);
  }
  return uniqueFixtures(pool) >= minFixtures ? pool : candidates;
}

/**
 * Candidate pool for one slip. `minFixtures` = distinct fixtures a slip needs (usually Max legs),
 * so a focused pool never makes slips impossible.
 */
export function strategyPool<T extends StrategyCandidate>(
  strategy: string,
  candidates: T[],
  minFixtures: number,
  oddsRange: { minOdds: number; maxOdds: number }
): T[] {
  const s = isUiStrategy(strategy) ? strategy : 'Smart';
  switch (s) {
    case 'Favorites':
    case 'Conservative':
      return takeBest(candidates, (c) => c.odds, minFixtures);
    case 'Underdogs':
    case 'Aggressive':
      return takeBest(candidates, (c) => -c.odds, minFixtures);
    case 'Balanced': {
      const lo = Math.max(1.0001, oddsRange.minOdds || 1.0001);
      const hi = Math.max(lo, oddsRange.maxOdds || lo);
      const mid = Math.sqrt(lo * hi);
      return takeBest(candidates, (c) => Math.abs(Math.log(c.odds / mid)), minFixtures);
    }
    case 'ValueHunter':
      return takeBest(
        candidates,
        (c) => (typeof c.marginPct === 'number' && Number.isFinite(c.marginPct) ? c.marginPct : Number.MAX_SAFE_INTEGER),
        minFixtures
      );
    default:
      return candidates;
  }
}

/** Legs for the next slip. `rand` returns [0, 1). */
export function strategyTargetLegs(strategy: string, minLegs: number, maxLegs: number, rand: () => number = Math.random): number {
  const lo = Math.max(1, Math.floor(minLegs || 1));
  const hi = Math.max(lo, Math.floor(maxLegs || lo));
  if (strategy === 'Conservative') return lo;
  if (strategy === 'Aggressive') return hi;
  return lo + Math.floor(rand() * (hi - lo + 1));
}

/** Canonical signature of a combination (order does not matter). */
export function slipSignature(outcomeIds: Array<string | number | undefined | null>): string {
  return outcomeIds
    .filter((x) => x != null && x !== '')
    .map(String)
    .sort()
    .join('\u0000');
}

interface BetWithOutcomes {
  outcomes?: Array<{ outcome?: { id?: string | number } | null } | null> | null;
}

function betOutcomeIds(bet: BetWithOutcomes): string[] {
  return (bet.outcomes ?? [])
    .map((o) => o?.outcome?.id)
    .filter((id): id is string | number => id != null && id !== '')
    .map(String);
}

/** Signatures + per-outcome slip counts of the bets that are already open. */
export function exposureFromBets(bets: BetWithOutcomes[]): { signatures: Set<string>; outcomeCounts: Map<string, number> } {
  const signatures = new Set<string>();
  const outcomeCounts = new Map<string, number>();
  for (const bet of bets) {
    const ids = betOutcomeIds(bet);
    if (ids.length === 0) continue;
    signatures.add(slipSignature(ids));
    for (const id of new Set(ids)) outcomeCounts.set(id, (outcomeCounts.get(id) ?? 0) + 1);
  }
  return { signatures, outcomeCounts };
}

export function addToExposure(outcomeCounts: Map<string, number>, outcomeIds: string[]): void {
  for (const id of new Set(outcomeIds.map(String))) outcomeCounts.set(id, (outcomeCounts.get(id) ?? 0) + 1);
}

/** False when the outcome already sits in `maxSlipsPerOutcome` slips (0 = no cap). */
export function outcomeUnderCap(outcomeCounts: Map<string, number>, outcomeId: string, maxSlipsPerOutcome: number): boolean {
  const cap = Math.floor(Number(maxSlipsPerOutcome) || 0);
  if (cap <= 0) return true;
  return (outcomeCounts.get(String(outcomeId)) ?? 0) < cap;
}

export interface SettledBetLike {
  id: string;
  amount: number;
  payout: number;
  currency: string;
  status?: string;
}

/**
 * Net result in USD of this session's bets that have settled (pending bets count as 0).
 * `toUsd` converts an amount in the bet's currency; returns null when no rate exists.
 */
export function sessionNetUsd(
  sessionBetIds: Iterable<string>,
  finishedBets: SettledBetLike[],
  toUsd: (amount: number, currency: string) => number | null
): { netUsd: number; settled: number } {
  const ids = new Set(sessionBetIds);
  let netUsd = 0;
  let settled = 0;
  for (const bet of finishedBets) {
    if (!ids.has(bet.id)) continue;
    const status = String(bet.status || '').toLowerCase();
    if (status === 'cancelled' || status === 'cancelpending') continue;
    const stake = toUsd(Number(bet.amount) || 0, bet.currency);
    const payout = toUsd(Number(bet.payout) || 0, bet.currency);
    if (stake == null || payout == null) continue;
    netUsd += payout - stake;
    settled += 1;
  }
  return { netUsd, settled };
}

export interface RiskLimits {
  stopLossUsd?: number;
  takeProfitUsd?: number;
  sessionMaxInvestUsd?: number;
  dailyStakeLimitUsd?: number;
}

export interface RiskState {
  sessionNetUsd: number;
  sessionInvestedUsd: number;
  dailyStakedUsd: number;
  /** USD stake of the bet about to be placed (0 for the cycle-start check). */
  nextStakeUsd: number;
}

/** Reason to stop AutoBet, or null when all limits allow the next bet. */
export function riskLimitStopReason(limits: RiskLimits, state: RiskState): string | null {
  const sl = Number(limits.stopLossUsd) || 0;
  const tp = Number(limits.takeProfitUsd) || 0;
  const maxInvest = Number(limits.sessionMaxInvestUsd) || 0;
  const daily = Number(limits.dailyStakeLimitUsd) || 0;
  const t = getT();
  const usd = formatUsd;
  if (sl > 0 && state.sessionNetUsd <= -sl) {
    return t(`Verlustgrenze erreicht: ${formatNet(state.sessionNetUsd)}, erlaubt sind ${usd(sl)} Verlust.`, `Loss limit reached: ${formatNet(state.sessionNetUsd)}, allowed is a loss of ${usd(sl)}.`);
  }
  if (tp > 0 && state.sessionNetUsd >= tp) {
    return t(`Gewinnziel erreicht: ${formatNet(state.sessionNetUsd)}, Ziel war ${usd(tp)}.`, `Profit target reached: ${formatNet(state.sessionNetUsd)}, target was ${usd(tp)}.`);
  }
  const eps = 1e-9;
  if (maxInvest > 0 && state.sessionInvestedUsd + state.nextStakeUsd > maxInvest + eps) {
    return t(`Einsatz je Sitzung ausgeschöpft: ${usd(state.sessionInvestedUsd)} von ${usd(maxInvest)}.`, `Stake per session used up: ${usd(state.sessionInvestedUsd)} of ${usd(maxInvest)}.`);
  }
  if (daily > 0 && state.dailyStakedUsd + state.nextStakeUsd > daily + eps) {
    return t(`Einsatz je Tag ausgeschöpft: ${usd(state.dailyStakedUsd)} von ${usd(daily)}.`, `Stake per day used up: ${usd(state.dailyStakedUsd)} of ${usd(daily)}.`);
  }
  return null;
}

const DAILY_STAKE_KEY = 'autobet_daily_stake';

function localDayKey(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** AutoBet stake placed today (local calendar day), in USD. */
export function readDailyStakeUsd(now: Date = new Date(), storage: Pick<Storage, 'getItem'> | null = safeStorage()): number {
  if (!storage) return 0;
  try {
    const raw = JSON.parse(storage.getItem(DAILY_STAKE_KEY) || 'null');
    if (raw && raw.day === localDayKey(now) && Number.isFinite(Number(raw.usd))) return Number(raw.usd);
  } catch {
    /* ignore broken value */
  }
  return 0;
}

export function addDailyStakeUsd(
  usd: number,
  now: Date = new Date(),
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()
): number {
  const next = readDailyStakeUsd(now, storage) + Math.max(0, Number(usd) || 0);
  if (storage) {
    try {
      storage.setItem(DAILY_STAKE_KEY, JSON.stringify({ day: localDayKey(now), usd: next }));
    } catch {
      /* ignore quota */
    }
  }
  return next;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
