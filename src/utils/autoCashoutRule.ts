/**
 * Auto-cashout rule (pure): decides from a bet's stake, cashout offer and open legs
 * whether the background auto-cashout should cash it out.
 */

import { getT } from '../i18n/useT';
import { formatTimes, formatUsd } from '../components/Pult/pultFormat';

export type AutoCashoutMode = 'usd' | 'multiple';

export interface AutoCashoutRule {
  mode: AutoCashoutMode;
  /** mode 'usd': cash out when the offer is worth at least this many USD. */
  targetUsd: number;
  /** mode 'multiple': cash out when the offer is at least this multiple of the stake (e.g. 3 = 3× stake). */
  targetMultiple: number;
  /** Only bets with at most this many unsettled legs (0 = any). */
  maxOpenLegs: number;
  /** Only cash out when the offer is at least this % of the fair (no-margin) value (0 = off). */
  minFairPct: number;
}

export interface CashoutBetView {
  /** Stake in the bet's currency. */
  stake: number;
  /** Highest possible payout multiplier of the slip (0 = unknown). */
  potentialMultiplier: number;
  /** USD per unit of the bet's currency, null when no rate is known. */
  usdRate: number | null;
  openLegs: number;
}

export function isRuleActive(rule: AutoCashoutRule): boolean {
  return rule.mode === 'multiple' ? Number(rule.targetMultiple) > 1 : Number(rule.targetUsd) > 0;
}

/** Cheap pre-check before asking Stake for a cashout offer: can this bet still reach the target at all? */
export function canReachTarget(bet: CashoutBetView, rule: AutoCashoutRule): boolean {
  if (!isRuleActive(rule)) return false;
  const maxLegs = Math.floor(Number(rule.maxOpenLegs) || 0);
  if (maxLegs > 0 && bet.openLegs > maxLegs) return false;
  const pm = Number(bet.potentialMultiplier) || 0;
  if (rule.mode === 'multiple') return pm <= 0 || pm >= rule.targetMultiple;
  if (bet.usdRate == null || !(bet.stake > 0)) return false;
  return pm <= 0 || bet.stake * pm * bet.usdRate >= rule.targetUsd;
}

/** True when the current cashout offer meets the rule. `cashoutValue` is in the bet's currency. */
export function shouldAutoCashout(bet: CashoutBetView & { cashoutValue: number }, rule: AutoCashoutRule): boolean {
  if (!canReachTarget(bet, rule)) return false;
  if (!(bet.cashoutValue > 0)) return false;
  if (rule.mode === 'multiple') return bet.stake > 0 && bet.cashoutValue / bet.stake >= rule.targetMultiple;
  return bet.usdRate != null && bet.cashoutValue * bet.usdRate >= rule.targetUsd;
}

/**
 * Fair-value filter: with `minFairPct` set, a cashout only goes through when the offer is at least
 * that share of the fair value. An unknown fair value blocks the cashout (cannot be checked).
 */
export function meetsFairFilter(pctOfFair: number | null, rule: Pick<AutoCashoutRule, 'minFairPct'>): boolean {
  const min = Number(rule.minFairPct) || 0;
  if (min <= 0) return true;
  return pctOfFair != null && pctOfFair >= min;
}

/** Kurztext für Meldungen */
export function describeRule(rule: AutoCashoutRule): string {
  const t = getT();
  return [
    rule.mode === 'multiple' ? t(`ab ${formatTimes(rule.targetMultiple)} Einsatz`, `from ${formatTimes(rule.targetMultiple)} stake`) : t(`ab ${formatUsd(rule.targetUsd)}`, `from ${formatUsd(rule.targetUsd)}`),
    rule.maxOpenLegs > 0 && t(`höchstens ${rule.maxOpenLegs} offene Tipps`, `at most ${rule.maxOpenLegs} open legs`),
    Number(rule.minFairPct) > 0 && t(`mindestens ${rule.minFairPct} % des fairen Werts`, `at least ${rule.minFairPct}% of fair value`),
  ].filter(Boolean).join(', ');
}
