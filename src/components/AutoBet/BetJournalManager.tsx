import { useEffect } from 'react';
import { useUserStore } from '../../store/userStore';
import { useFinishedSportBets } from '../../store/finishedSportBets';
import { applyFinishedBets, loadBetJournal, useBetJournalStore } from '../../store/betJournalStore';
import { useSportsFxRates } from '../../hooks/useSportsFxRates';

/** Keeps the bet journal in sync: loads it per account and adds results of finished bets. */
export function BetJournalManager() {
  const userId = useUserStore((s) => s.user?.id);
  const userName = useUserStore((s) => s.user?.name);
  const finished = useFinishedSportBets(userId, userName);
  const { usdRates } = useSportsFxRates();
  const loaded = useBetJournalStore((s) => s.loaded);
  const account = useBetJournalStore((s) => s.account);

  useEffect(() => {
    if (!userId) return;
    if (account !== userId) void loadBetJournal(userId);
  }, [userId, account]);

  useEffect(() => {
    if (!loaded || account !== userId || finished.bets.length === 0) return;
    if (Object.keys(usdRates).length === 0) return;
    applyFinishedBets(finished.bets, usdRates);
  }, [loaded, account, userId, finished.bets, usdRates]);

  return null;
}
