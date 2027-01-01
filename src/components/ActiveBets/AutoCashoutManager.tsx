import { useEffect, useRef } from 'react';
import { getT } from '../../i18n/useT';
import { StakeApi } from '../../api/client';
import { Queries } from '../../api/queries';
import { useUserStore, type SportBet } from '../../store/userStore';
import { useUiStore } from '../../store/uiStore';
import { useAutoCashoutStore } from '../../store/autoCashoutStore';
import { useSportsFxRates } from '../../hooks/useSportsFxRates';
import { isOpenBet } from './betText';
import { processSingleBet, BATCH_DELAY_MS, PARALLEL_BATCH_SIZE } from '../../hooks/useCashoutOffers';
import { fetchAllActiveSportBets } from '../../services/activeSportBets';
import { getOpenLegsCount, isCashoutDisabledByCustomPrices } from '../../services/cashoutService';
import { computeBetFairValue } from '../../services/fairValueService';
import {
  canReachTarget,
  describeRule,
  isRuleActive,
  meetsFairFilter,
  shouldAutoCashout,
  type CashoutBetView,
} from '../../utils/autoCashoutRule';

/** Fired after the background auto-cashout cashed a bet out (detail: { betId }). */
export const AUTO_CASHOUT_EVENT = 'auto-cashout-executed';

function betView(bet: SportBet, rates: Record<string, number>): CashoutBetView {
  const cur = String(bet.currency || '').toLowerCase();
  const rate = cur === 'usd' ? 1 : rates[cur];
  const potential = Math.max(
    Number(bet.potentialMultiplier) || 0,
    Number(bet.payoutMultiplier) || 0,
    Number(bet.adjustments?.payoutMultiplier) || 0
  );
  return {
    stake: Number(bet.amount) || 0,
    potentialMultiplier: potential,
    usdRate: Number.isFinite(rate) && rate > 0 ? rate : null,
    openLegs: getOpenLegsCount(bet),
  };
}

/**
 * Background auto-cashout: runs while the app is open, independent of which tab is visible.
 * Every `intervalSec` it loads the open bets, asks Stake for cashout offers of the bets that can
 * still reach the target, and cashes out those that meet the rule.
 */
export function AutoCashoutManager() {
  const enabled = useAutoCashoutStore((s) => s.enabled);
  const intervalSec = useAutoCashoutStore((s) => s.intervalSec);
  const userName = useUserStore((s) => s.user?.name);
  const { usdRates } = useSportsFxRates();
  const ratesRef = useRef(usdRates);
  ratesRef.current = usdRates;

  useEffect(() => {
    if (!enabled || !userName) return;
    let cancelled = false;
    let running = false;

    const run = async () => {
      if (running || cancelled) return;
      running = true;
      let checked = 0;
      let cashed = 0;
      try {
        const rule = useAutoCashoutStore.getState();
        if (!isRuleActive(rule)) return;
        const bets = await fetchAllActiveSportBets(userName);
        if (cancelled) return;
        const candidates = bets.filter(
          (b) =>
            isOpenBet(b) &&
            !b.customBet &&
            !b.cashoutDisabled &&
            !isCashoutDisabledByCustomPrices(b) &&
            !!b.bet?.iid &&
            canReachTarget(betView(b, ratesRef.current), rule)
        );
        for (let i = 0; i < candidates.length; i += PARALLEL_BATCH_SIZE) {
          if (cancelled || !useAutoCashoutStore.getState().enabled) break;
          const results = await Promise.all(candidates.slice(i, i + PARALLEL_BATCH_SIZE).map(processSingleBet));
          for (const bet of results) {
            checked += 1;
            const multiplier = Number(bet.cashoutMultiplier) || 0;
            if (bet.cashoutDisabled || multiplier <= 0) continue;
            const view = betView(bet, ratesRef.current);
            const current = useAutoCashoutStore.getState();
            if (cancelled || !current.enabled) break;
            const offer = view.stake * multiplier;
            if (!shouldAutoCashout({ ...view, cashoutValue: offer }, current)) continue;
            if (Number(current.minFairPct) > 0) {
              const fair = await computeBetFairValue(bet, offer).catch(() => null);
              if (!meetsFairFilter(fair?.pctOfFair ?? null, current)) continue;
              if (cancelled || !useAutoCashoutStore.getState().enabled) break;
            }
            try {
              const result = await StakeApi.mutate(Queries.CashoutSportBet, { betId: bet.id, multiplier });
              if (result?.data?.cashoutSportBet) {
                cashed += 1;
                const store = useUserStore.getState();
                store.setActiveBets(store.activeBets.filter((b) => b.id !== bet.id));
                window.dispatchEvent(new CustomEvent(AUTO_CASHOUT_EVENT, { detail: { betId: bet.id } }));
                useUiStore.getState().showToast(getT()(`Automatisch ausgezahlt (${describeRule(current)})`, `Cashed out automatically (${describeRule(current)})`), 'success');
              }
            } catch (err) {
              console.error(`Auto cashout failed for ${bet.id}`, err);
            }
          }
          if (i + PARALLEL_BATCH_SIZE < candidates.length) {
            await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
          }
        }
      } catch (err) {
        console.error('Auto cashout check failed', err);
      } finally {
        running = false;
        if (!cancelled) useAutoCashoutStore.getState().markRun(checked, cashed);
      }
    };

    void run();
    const timer = setInterval(() => void run(), Math.max(20, Number(intervalSec) || 60) * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled, userName, intervalSec]);

  return null;
}
