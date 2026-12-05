import { StakeApi } from '../api/client';
import { Queries } from '../api/queries';
import type { SportBet } from '../store/userStore';
import { ACTIVE_SPORT_BETS_MAX_TOTAL, ACTIVE_SPORT_BETS_PAGE_SIZE } from '../constants/sportsBetLimits';

/** Loads all open sport bets of a user (paged, up to the Stake account cap), deduplicated by id. */
export async function fetchAllActiveSportBets(userName: string): Promise<SportBet[]> {
  let offset = 0;
  const all: SportBet[] = [];
  while (all.length < ACTIVE_SPORT_BETS_MAX_TOTAL) {
    const res = await StakeApi.query<{ user?: { activeSportBets?: SportBet[] } }>(Queries.FetchActiveSportBets, {
      limit: ACTIVE_SPORT_BETS_PAGE_SIZE,
      offset,
      name: userName,
    });
    if (res.errors) break;
    const batch = res.data?.user?.activeSportBets ?? [];
    if (batch.length > 0) all.push(...batch);
    if (batch.length < ACTIVE_SPORT_BETS_PAGE_SIZE) break;
    offset += ACTIVE_SPORT_BETS_PAGE_SIZE;
    await new Promise((r) => setTimeout(r, 300));
  }
  return Array.from(new Map(all.map((b) => [b.id, b])).values());
}
