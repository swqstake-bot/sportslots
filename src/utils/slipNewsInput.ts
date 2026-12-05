/**
 * Input for the AI news check of one bet slip: only the open legs, no stake or account data.
 */
import type { SportBet, SportBetOutcome } from '../store/userStore';

export const NEWS_CHECK_MAX_LEGS = 12;

export interface NewsCheckLeg {
  index: number;
  fixture: string;
  market: string;
  pick: string;
  odds: number;
  live: { score: string; matchStatus: string; clock: string } | null;
}

export function isOpenLeg(leg: SportBetOutcome | undefined): boolean {
  const s = String(leg?.status ?? '').toLowerCase();
  return !['won', 'win', 'lost', 'loss', 'void', 'cancelled', 'refund', 'refunded', 'cashout'].includes(s);
}

export function buildNewsCheckInput(bet: SportBet, now = new Date()): { now: string; legs: NewsCheckLeg[]; openLegs: number; skippedLegs: number } {
  const open: NewsCheckLeg[] = [];
  (bet.outcomes || []).forEach((leg, index) => {
    if (!isOpenLeg(leg)) return;
    const ev = leg?.fixture?.eventStatus;
    const started = ev && ev.matchStatus && !/not.?started|^ns$|scheduled/i.test(ev.matchStatus);
    open.push({
      index,
      fixture: String(leg?.fixture?.name || ''),
      market: String(leg?.market?.name || ''),
      pick: String(leg?.outcome?.name || ''),
      odds: Number(leg?.odds ?? leg?.outcome?.odds ?? 0) || 0,
      live: started
        ? { score: `${ev.homeScore ?? 0}-${ev.awayScore ?? 0}`, matchStatus: String(ev.matchStatus), clock: String(ev.clock?.matchTime || '') }
        : null,
    });
  });
  const legs = open.slice(0, NEWS_CHECK_MAX_LEGS);
  return { now: now.toISOString(), legs, openLegs: open.length, skippedLegs: open.length - legs.length };
}

/** Cache key: the slip plus which legs are still open (a settled leg makes a new check worthwhile). */
export function newsCheckCacheKey(bet: SportBet): string {
  const openIds = (bet.outcomes || []).filter(isOpenLeg).map((l, i) => l?.id ?? i);
  return `${bet.id}:${openIds.join(',')}`;
}
