import { useEffect, useRef, useState } from 'react';
import type { SportBet, SportBetOutcome } from '../../store/userStore';
import {
  getCashoutValue,
  getEffectiveOdds,
  getOpenLegsCount,
  isCashoutBetStatus,
  isSuccessfulFinishedBet,
  resolveCashoutMultiplierForBet,
} from '../../services/cashoutService';
import { formatAmount } from '../Casino/utils/formatAmount';
import { toUsd } from '../Logger/loggerUtils';
import { marketKeywordHaystack, normalizeMatchText } from '../../utils/marketKeywordFilter';
import { formatSportBetShareIdForCopy } from '../../utils/stakeSportsUrl';
import { MatchTracker } from './MatchTracker';
import { computeBetFairValue, type BetFairValue } from '../../services/fairValueService';
import { AiSlipNewsCheck } from '../AI/AiSlipNewsCheck';

function getLegStatus(outcome: SportBetOutcome): 'won' | 'lost' | 'open' {
  const s = (outcome?.status ?? '').toLowerCase();
  if (s === 'won' || s === 'win') return 'won';
  if (s === 'lost' || s === 'loss') return 'lost';
  return 'open';
}

function formatCurrency(amount: number, currency: string): string {
  const curr = (currency || '').toLowerCase();
  const isFiat = ['usd', 'eur', 'jpy', 'usdc', 'usdt', 'brl', 'cad', 'cny', 'idr', 'inr', 'krw', 'mxn', 'php', 'pln', 'rub', 'try', 'vnd'].includes(curr);
  const isZeroDecimal = ['idr', 'jpy', 'krw', 'vnd'].includes(curr);
  let val = amount;
  if (isFiat && !isZeroDecimal) val = amount * 100;
  return `${formatAmount(val, currency)} ${(currency || 'UNK').toUpperCase()}`;
}

function resolvePreviewStatus(bet: SportBet): { label: string; tone: 'active' | 'won' | 'lost' | 'neutral' } {
  const statusLower = String(bet.status ?? '').toLowerCase();
  if (isSuccessfulFinishedBet(bet)) {
    return { label: isCashoutBetStatus(bet) ? 'Cashout' : 'Won', tone: 'won' };
  }
  if (statusLower === 'lost' || statusLower === 'settled' || statusLower === 'cancelled') return { label: 'Lost', tone: 'lost' };
  if (bet.active || statusLower === 'active' || statusLower === 'confirmed') return { label: 'Active', tone: 'active' };
  return { label: bet.status || '—', tone: 'neutral' };
}

export interface BetPreviewPanelProps {
  bet: SportBet;
  matchSearch: string;
  onMatchSearchChange: (value: string) => void;
  onClose: () => void;
  onCashout?: (betId: string, multiplier: number) => void;
  usdRates?: Record<string, number>;
  variant?: 'modal' | 'inline';
}

export function BetPreviewPanel({
  bet,
  matchSearch,
  onMatchSearchChange,
  onClose,
  onCashout,
  usdRates = {},
  variant = 'modal',
}: BetPreviewPanelProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const selectionsRef = useRef<HTMLDivElement>(null);
  const cashoutVal = getCashoutValue(bet);
  const cashoutMult = resolveCashoutMultiplierForBet(bet);
  const statusLower = String(bet.status || '').toLowerCase();
  const canShowCashoutUi =
    (bet.active || statusLower === 'active' || statusLower === 'confirmed' || statusLower === 'pending' || statusLower === 'open')
    && !bet.cashoutDisabled && cashoutVal > 0 && cashoutMult > 0;

  const [fairState, setFairState] = useState<BetFairValue | null>(null);
  useEffect(() => {
    if (!canShowCashoutUi) return;
    let alive = true;
    computeBetFairValue(bet, cashoutVal)
      .then((v) => {
        if (alive) setFairState(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bet, canShowCashoutUi, cashoutVal]);
  const fair = canShowCashoutUi && fairState?.betId === bet.id ? fairState : null;

  const outcomes = bet.outcomes ?? [];
  const searchWords = normalizeMatchText(matchSearch).match(/[\p{L}\p{N}]+/gu) ?? [];
  const visibleOutcomes = searchWords.length > 0 ? outcomes.filter((leg) => {
    const text = marketKeywordHaystack([leg?.fixture?.name, leg?.outcome?.name, leg?.market?.name]);
    return searchWords.every((word) => text.includes(word));
  }) : outcomes;
  const firstFixture = outcomes[0]?.fixture?.name ?? 'Bet';
  const legsTotal = outcomes.length;
  const openLegs = getOpenLegsCount(bet);
  const { label: statusLabel, tone: statusTone } = resolvePreviewStatus(bet);

  const rawSportsReference = String(bet.bet?.iid || bet.iid || '');
  const sportsReference = formatSportBetShareIdForCopy(rawSportsReference) || '';
  const shortRef = sportsReference
    ? sportsReference.length > 14
      ? `${sportsReference.slice(0, 6)}…${sportsReference.slice(-4)}`
      : sportsReference
    : '—';

  const formatUsd = (amount: number, currency: string) => {
    const usd = toUsd(amount, currency, usdRates);
    return formatCurrency(usd, 'usd');
  };

  const effectiveOdds = getEffectiveOdds(bet);
  const potentialWinAmount =
    bet.payout != null && bet.payout > 0
      ? bet.payout
      : Math.max(0, (bet.amount || 0) * (effectiveOdds || 0));

  const cashoutProgress = effectiveOdds > 0
    ? Math.min(100, Math.max(0, (cashoutMult / effectiveOdds) * 100))
    : 0;

  const handleCashout = () => {
    if (onCashout && cashoutMult > 0) onCashout(bet.id, cashoutMult);
  };

  const copyRef = () => {
    if (!sportsReference) return;
    void navigator.clipboard.writeText(sportsReference).catch(() => {});
  };

  const changeMatchSearch = (value: string) => {
    onMatchSearchChange(value);
    selectionsRef.current?.scrollTo(0, 0);
  };

  return (
    <div
      className={`bet-preview-panel bet-preview-panel--${variant}`.trim()}
      style={variant === 'modal' ? { background: 'var(--app-bg-card)', border: '1px solid var(--app-border)' } : undefined}
      onClick={variant === 'modal' ? (e) => e.stopPropagation() : undefined}
    >
      <header className="bet-preview-head">
        <div className="bet-preview-head-text">
          <h3 className="bet-preview-head-title" title={firstFixture}>{firstFixture}</h3>
          <div className="bet-preview-head-meta">
            <span className={`bet-preview-head-status bet-preview-head-status--${statusTone}`}>{statusLabel}</span>
            {legsTotal > 0 && (
              <span className="bet-preview-head-chip">{openLegs}/{legsTotal} legs open</span>
            )}
            <button type="button" className="bet-preview-head-id" onClick={copyRef} disabled={!sportsReference} title={sportsReference ? `Copy ${sportsReference}` : 'No sport bet ID'}>
              {shortRef}
            </button>
          </div>
        </div>
        {legsTotal > 0 && (
          <div className="bet-preview-search">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="10.8" cy="10.8" r="6.4" />
              <path d="m16 16 4.4 4.4" />
            </svg>
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search matches in this bet slip"
              placeholder="Search matches"
              value={matchSearch}
              onChange={(event) => changeMatchSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && matchSearch) {
                  event.preventDefault();
                  event.stopPropagation();
                  changeMatchSearch('');
                }
              }}
            />
            {matchSearch && (
              <button type="button" className="bet-preview-search-clear" aria-label="Clear match search" onClick={() => {
                changeMatchSearch('');
                searchInputRef.current?.focus();
              }}>×</button>
            )}
          </div>
        )}
        <button type="button" onClick={onClose} className="bet-preview-panel-close" aria-label="Close preview">
          ✕
        </button>
      </header>

      <section className="bet-preview-kpi">
        <div className="bet-preview-kpi-cell">
          <span className="bet-preview-kpi-value">{formatUsd(bet.amount, bet.currency)}</span>
          <span className="bet-preview-kpi-label">Stake</span>
        </div>
        <div className="bet-preview-kpi-cell">
          <span className="bet-preview-kpi-value bet-preview-kpi-value--accent">{formatUsd(potentialWinAmount, bet.currency)}</span>
          <span className="bet-preview-kpi-label">Return</span>
        </div>
        <div className="bet-preview-kpi-cell">
          <span className="bet-preview-kpi-value bet-preview-kpi-value--accent">{effectiveOdds.toFixed(2)}x</span>
          <span className="bet-preview-kpi-label">Odds</span>
        </div>
        <div className="bet-preview-kpi-cell">
          <span className={`bet-preview-kpi-value ${canShowCashoutUi ? 'bet-preview-kpi-value--accent' : ''}`.trim()}>
            {canShowCashoutUi ? formatUsd(cashoutVal, bet.currency) : '–'}
          </span>
          <span className="bet-preview-kpi-label">Cashout</span>
        </div>
      </section>

      {canShowCashoutUi && (
        <div className="bet-preview-cashout-strip">
          <div className="bet-preview-cashout-track" aria-hidden>
            <div className="bet-preview-cashout-fill" style={{ width: `${cashoutProgress}%` }} />
          </div>
          {onCashout && (
            <button type="button" onClick={handleCashout} className="bet-preview-cashout-btn">
              Cashout {formatUsd(cashoutVal, bet.currency)}
            </button>
          )}
        </div>
      )}
      {canShowCashoutUi && (
        <p
          className="bet-preview-fair"
          title="Fair value = payout × win chance of the open legs with the bookmaker margin removed (from current odds)."
        >
          {!fair
            ? 'Checking fair value…'
            : fair.fairValue == null
              ? 'Fair value unavailable (current odds of an open leg could not be loaded).'
              : `Fair value ${formatUsd(fair.fairValue, bet.currency)} · offer ${fair.pctOfFair == null ? '—' : `${fair.pctOfFair.toFixed(0)}%`} of fair${fair.estimated ? ' (estimated margin)' : ''}`}
        </p>
      )}

      {statusTone === 'active' && <AiSlipNewsCheck bet={bet} />}

      <div className="bet-preview-legs-head">
        <span>Selections</span>
        <span className="bet-preview-legs-count" aria-live="polite">
          {searchWords.length > 0 ? `${visibleOutcomes.length} / ${legsTotal}` : legsTotal}
        </span>
      </div>

      <div className="bet-preview-panel-legs" ref={selectionsRef}>
        {searchWords.length > 0 && visibleOutcomes.length === 0 && (
          <p className="bet-preview-search-empty">No matches in this bet slip.</p>
        )}
        {visibleOutcomes.map((o, i) => {
          const legStatus = getLegStatus(o);
          const legProb = fair && legStatus === 'open' ? fair.legProbabilities[outcomes.indexOf(o)] : null;
          return (
            <div key={o?.id ?? i} className={`bet-preview-leg-row bet-preview-leg-row--${legStatus}`}>
              <span className={`bet-preview-leg-dot bet-preview-leg-dot--${legStatus}`} aria-hidden />
              <div className="bet-preview-leg-content">
                <div className="bet-preview-leg-primary">
                  <span className="bet-preview-leg-pick" title={o?.outcome?.name}>
                    {o?.outcome?.name ?? '–'}
                  </span>
                  <span className="bet-preview-leg-odds">
                    {legProb != null ? (
                      <span className="bet-preview-leg-fair" title="Win chance now, bookmaker margin removed">
                        {(legProb * 100).toFixed(0)}% ·{' '}
                      </span>
                    ) : null}
                    {(o?.odds ?? o?.outcome?.odds ?? 0).toFixed(2)}x
                  </span>
                </div>
                <div className="bet-preview-leg-secondary">
                  {o?.market?.name}
                  {o?.fixture?.name ? ` · ${o.fixture.name}` : ''}
                </div>
                {o?.fixture?.eventStatus && (
                  <MatchTracker fixture={o.fixture} compact />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
