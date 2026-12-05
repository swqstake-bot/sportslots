/**
 * Condenses the bet journal into the numbers the AI analyst gets (K1). The app computes every figure;
 * the AI only interprets them. Raw history is never sent, only aggregates and the 10 best/worst slips.
 */
import { aggregateBy, summarize, type BetJournalEntry, type JournalBucket, type JournalGroupBy, type JournalSummary } from './betJournal';
import { calibrationRows } from './calibration';

const GROUPS: JournalGroupBy[] = ['strategy', 'profile', 'sport', 'legs', 'odds', 'shield', 'live', 'source', 'weekday'];
const MAX_BUCKETS = 15;
const DAY_MS = 86_400_000;

const r2 = (n: number | null | undefined): number | null => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

function compactSummary(s: JournalSummary) {
  return {
    bets: s.bets,
    settled: s.settled,
    open: s.pending,
    won: s.won,
    stakeUsd: r2(s.stakeUsd),
    netUsd: r2(s.netUsd),
    roiPct: r2(s.roiPct),
    hitRatePct: r2(s.hitRatePct),
  };
}

function compactBuckets(buckets: JournalBucket[]) {
  return buckets.slice(0, MAX_BUCKETS).map((b) => ({ key: b.key, ...compactSummary(b) }));
}

/** Local time of day in 4-hour blocks (00–04, 04–08, …). */
export function hourBlock(ms: number): string {
  const h = new Date(ms).getHours();
  const from = Math.floor(h / 4) * 4;
  return `${String(from).padStart(2, '0')}–${String(from + 4).padStart(2, '0')}`;
}

function byHourBlock(entries: BetJournalEntry[]) {
  const groups = new Map<string, BetJournalEntry[]>();
  for (const e of entries) {
    const k = hourBlock(e.createdAt);
    const list = groups.get(k);
    if (list) list.push(e);
    else groups.set(k, [e]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => ({ key, ...compactSummary(summarize(list)) }));
}

function slipView(e: BetJournalEntry) {
  return {
    date: new Date(e.createdAt).toISOString().slice(0, 16).replace('T', ' '),
    source: e.source,
    profile: e.profile || null,
    strategy: e.strategy || null,
    sport: e.sport || null,
    legs: e.legs,
    totalOdds: r2(e.totalOdds),
    shield: Boolean(e.shield),
    live: e.live ?? null,
    result: e.result,
    stakeUsd: r2(e.stakeUsd),
    netUsd: r2((e.payoutUsd ?? 0) - (e.stakeUsd ?? 0)),
  };
}

export interface AnalystInputOptions {
  periodLabel: string;
  sourceLabel: string;
  now?: number;
}

export function buildAnalystInput(entries: BetJournalEntry[], options: AnalystInputOptions) {
  const now = options.now ?? Date.now();
  const settled = entries.filter((e) => e.result !== 'pending' && e.result !== 'void' && typeof e.stakeUsd === 'number' && typeof e.payoutUsd === 'number');
  const byNet = [...settled].sort((a, b) => ((b.payoutUsd ?? 0) - (b.stakeUsd ?? 0)) - ((a.payoutUsd ?? 0) - (a.stakeUsd ?? 0)));
  const recentCut = now - 7 * DAY_MS;
  const breakdowns: Record<string, ReturnType<typeof compactBuckets>> = Object.fromEntries(
    GROUPS.map((g) => [g, compactBuckets(aggregateBy(entries, g))])
  );
  breakdowns.hourOfDay = byHourBlock(entries);
  const bestCount = Math.min(10, Math.ceil(byNet.length / 2));

  return {
    view: { period: options.periodLabel, source: options.sourceLabel },
    totals: compactSummary(summarize(entries)),
    breakdowns,
    calibration: calibrationRows(entries).map((row) => ({
      band: row.band,
      slips: row.slips,
      wins: row.wins,
      impliedHitPct: r2(row.impliedHitPct),
      actualHitPct: r2(row.actualHitPct),
      ratio: r2(row.ratio),
      significant: row.significant,
    })),
    trend: {
      last7Days: compactSummary(summarize(entries.filter((e) => e.createdAt >= recentCut))),
      before: compactSummary(summarize(entries.filter((e) => e.createdAt < recentCut))),
    },
    bestSlips: byNet.slice(0, bestCount).map(slipView),
    worstSlips: byNet.slice(bestCount).slice(-10).reverse().map(slipView),
  };
}
