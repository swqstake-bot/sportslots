/**
 * Bet journal (pure part): one entry per sport bet with where it came from (AutoBet, Copy, untagged),
 * the settings it was placed with and, once settled, its result in USD. Feeds the Results tab.
 */

export type JournalSource = 'autobet' | 'copy' | 'untagged';
export type JournalResult = 'pending' | 'won' | 'lost' | 'cashout' | 'void';

export interface BetJournalEntry {
  /** Stake sport bet id. */
  id: string;
  source: JournalSource;
  createdAt: number;
  /** Profile last loaded in the AutoBet/Copy panel when the bet was placed. */
  profile?: string;
  strategy?: string;
  /** Sport slug(s) of the legs, e.g. "soccer" or "mixed". */
  sport?: string;
  gameType?: string;
  legs: number;
  /** Total odds of the slip (after Stake Shield when used). */
  totalOdds: number;
  shield?: boolean;
  live?: boolean;
  /** Copy only: the copied user. */
  copiedUser?: string;
  currency?: string;
  amount?: number;
  stakeUsd?: number;
  result: JournalResult;
  payout?: number;
  payoutUsd?: number;
  settledAt?: number;
}

/** Minimal shape of a finished Stake sport bet. */
export interface FinishedBetLike {
  id: string;
  status?: string;
  amount?: number;
  payout?: number;
  currency?: string;
  createdAt?: string;
  payoutMultiplier?: number;
  potentialMultiplier?: number;
  adjustments?: { payoutMultiplier?: number } | null;
  outcomes?: unknown[] | null;
}

export type UsdRates = Record<string, number>;

export function usdValue(amount: number | undefined, currency: string | undefined, rates: UsdRates): number | undefined {
  const n = Number(amount);
  if (!Number.isFinite(n)) return undefined;
  const cur = String(currency || '').toLowerCase();
  if (cur === 'usd') return n;
  const rate = rates[cur];
  return Number.isFinite(rate) && rate > 0 ? n * rate : undefined;
}

const FINISHED = new Set(['settled', 'settledmanual', 'settledpending', 'cashout', 'cashoutpending', 'cancelled', 'cancelpending']);

/** Result of a finished bet, or 'pending' while it is still open. */
export function classifyResult(bet: Pick<FinishedBetLike, 'status' | 'payout'>): JournalResult {
  const status = String(bet.status || '').toLowerCase();
  if (!FINISHED.has(status)) return 'pending';
  if (status.startsWith('cancel')) return 'void';
  if (status.startsWith('cashout')) return 'cashout';
  return Number(bet.payout) > 0 ? 'won' : 'lost';
}

function slipOdds(bet: FinishedBetLike): number {
  return Math.max(
    Number(bet.adjustments?.payoutMultiplier) || 0,
    Number(bet.potentialMultiplier) || 0,
    Number(bet.payoutMultiplier) || 0
  );
}

/**
 * Adds the result of a finished bet to its journal entry, or creates an untagged entry for bets
 * the app did not place. Returns null when nothing changes.
 */
export function mergeFinishedBet(existing: BetJournalEntry | undefined, bet: FinishedBetLike, rates: UsdRates, now = Date.now()): BetJournalEntry | null {
  const result = classifyResult(bet);
  if (result === 'pending') return null;
  // Settled entries change only to fill in USD values that were missing (no FX rate at the time).
  if (existing && existing.result !== 'pending' && typeof existing.payoutUsd === 'number' && typeof existing.stakeUsd === 'number') return null;
  const currency = bet.currency || existing?.currency;
  const amount = Number(bet.amount);
  const payout = Number(bet.payout) || 0;
  const stakeUsd = existing?.stakeUsd ?? usdValue(amount, currency, rates);
  const payoutUsd = result === 'void' ? stakeUsd : usdValue(payout, currency, rates);
  if (existing) {
    if (existing.result !== 'pending' && (payoutUsd === undefined || stakeUsd === undefined)) return null;
    return { ...existing, result, payout, payoutUsd, stakeUsd, currency, amount: existing.amount ?? amount, settledAt: existing.settledAt ?? now };
  }
  const created = Date.parse(String(bet.createdAt || ''));
  return {
    id: String(bet.id),
    source: 'untagged',
    createdAt: Number.isFinite(created) ? created : now,
    legs: Array.isArray(bet.outcomes) ? bet.outcomes.length : 0,
    totalOdds: slipOdds(bet),
    currency,
    amount,
    stakeUsd,
    result,
    payout,
    payoutUsd,
    settledAt: now,
  };
}

export interface JournalSummary {
  bets: number;
  settled: number;
  pending: number;
  won: number;
  stakeUsd: number;
  returnUsd: number;
  netUsd: number;
  /** Net / stake of settled bets in percent; null without settled stake. */
  roiPct: number | null;
  /** Won (incl. cashout with profit) / settled in percent. */
  hitRatePct: number | null;
}

/** Settled, non-void entries with known USD values count for ROI. */
function countsForRoi(e: BetJournalEntry): boolean {
  return e.result !== 'pending' && e.result !== 'void' && typeof e.stakeUsd === 'number' && typeof e.payoutUsd === 'number';
}

export function summarize(entries: BetJournalEntry[]): JournalSummary {
  let settled = 0;
  let pending = 0;
  let won = 0;
  let stakeUsd = 0;
  let returnUsd = 0;
  for (const e of entries) {
    if (e.result === 'pending') {
      pending += 1;
      continue;
    }
    if (!countsForRoi(e)) continue;
    settled += 1;
    stakeUsd += e.stakeUsd as number;
    returnUsd += e.payoutUsd as number;
    if ((e.payoutUsd as number) > (e.stakeUsd as number)) won += 1;
  }
  const netUsd = returnUsd - stakeUsd;
  return {
    bets: entries.length,
    settled,
    pending,
    won,
    stakeUsd,
    returnUsd,
    netUsd,
    roiPct: stakeUsd > 0 ? (netUsd / stakeUsd) * 100 : null,
    hitRatePct: settled > 0 ? (won / settled) * 100 : null,
  };
}

export type JournalGroupBy = 'strategy' | 'profile' | 'sport' | 'legs' | 'odds' | 'shield' | 'live' | 'source' | 'weekday';

export const GROUP_LABELS: Record<JournalGroupBy, string> = {
  strategy: 'Strategy',
  profile: 'Profile',
  sport: 'Sport',
  legs: 'Legs',
  odds: 'Total odds',
  shield: 'Stake Shield',
  live: 'Live / upcoming',
  source: 'Source',
  weekday: 'Weekday',
};

const ODDS_BANDS: Array<[number, string]> = [
  [2, 'under 2'],
  [5, '2 – 5'],
  [10, '5 – 10'],
  [25, '10 – 25'],
  [100, '25 – 100'],
];

export function oddsBand(odds: number): string {
  if (!(odds > 0)) return 'unknown';
  for (const [limit, label] of ODDS_BANDS) if (odds < limit) return label;
  return '100+';
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function groupKey(e: BetJournalEntry, by: JournalGroupBy): string {
  switch (by) {
    case 'strategy':
      return e.strategy || (e.source === 'autobet' ? 'unknown' : `(${e.source})`);
    case 'profile':
      return e.profile || '(no profile)';
    case 'sport':
      return e.sport || 'unknown';
    case 'legs':
      return e.legs >= 6 ? '6+' : e.legs > 0 ? String(e.legs) : 'unknown';
    case 'odds':
      return oddsBand(e.totalOdds);
    case 'shield':
      return e.shield ? 'with shield' : 'no shield';
    case 'live':
      return e.live == null ? 'unknown' : e.live ? 'live' : 'upcoming';
    case 'source':
      return e.source;
    case 'weekday':
      return WEEKDAYS.at(new Date(e.createdAt).getDay()) ?? 'unknown';
  }
}

const ORDERED_KEYS: Partial<Record<JournalGroupBy, string[]>> = {
  legs: ['1', '2', '3', '4', '5', '6+', 'unknown'],
  odds: [...ODDS_BANDS.map(([, label]) => label), '100+', 'unknown'],
  weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

export interface JournalBucket extends JournalSummary {
  key: string;
}

/** Summary per group. Natural order for legs/odds/weekday, otherwise by settled stake (largest first). */
export function aggregateBy(entries: BetJournalEntry[], by: JournalGroupBy): JournalBucket[] {
  const groups = new Map<string, BetJournalEntry[]>();
  for (const e of entries) {
    const k = groupKey(e, by);
    const list = groups.get(k);
    if (list) list.push(e);
    else groups.set(k, [e]);
  }
  const buckets = [...groups.entries()].map(([key, list]) => ({ key, ...summarize(list) }));
  const order = ORDERED_KEYS[by];
  if (order) return buckets.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return buckets.sort((a, b) => b.stakeUsd - a.stakeUsd || b.bets - a.bets);
}

export interface JournalFilter {
  source: JournalSource | 'all';
  /** Only bets placed at or after this time (ms); 0 = all time. */
  sinceMs: number;
}

export function filterEntries(entries: BetJournalEntry[], filter: JournalFilter): BetJournalEntry[] {
  return entries.filter((e) => (filter.source === 'all' || e.source === filter.source) && e.createdAt >= filter.sinceMs);
}
