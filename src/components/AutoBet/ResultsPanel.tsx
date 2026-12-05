import { useEffect, useMemo, useState } from 'react';
import { useBetJournalStore } from '../../store/betJournalStore';
import {
  aggregateBy,
  filterEntries,
  GROUP_LABELS,
  summarize,
  type JournalBucket,
  type JournalGroupBy,
  type JournalSource,
} from '../../utils/betJournal';
import { calibrationRows, CALIBRATION_MIN_SLIPS, type CalibrationRow } from '../../utils/calibration';
import { AiAnalystPanel } from '../AI/AiAnalystPanel';
import './results-panel.css';

const PERIODS = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['all', 'All time'],
] as const;

type PeriodId = (typeof PERIODS)[number][0];

const SOURCES: Array<[JournalSource | 'all', string]> = [
  ['all', 'All'],
  ['autobet', 'AutoBet'],
  ['copy', 'Copy'],
  ['untagged', 'Untagged'],
];

const GROUPS: JournalGroupBy[] = ['strategy', 'profile', 'sport', 'legs', 'odds', 'shield', 'live', 'weekday', 'source'];

function usd(n: number): string {
  const sign = n < 0 ? '−' : '';
  return `${sign}$${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pct(n: number | null): string {
  return n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function tone(n: number | null): string {
  if (n == null || Math.abs(n) < 1e-9) return '';
  return n > 0 ? 'is-pos' : 'is-neg';
}

/** Results tab: ROI of placed bets by strategy, profile, sport, legs, odds band and more. */
export function ResultsPanel() {
  const entries = useBetJournalStore((s) => s.entries);
  const loaded = useBetJournalStore((s) => s.loaded);
  const error = useBetJournalStore((s) => s.error);
  const [source, setSource] = useState<JournalSource | 'all'>('autobet');
  const [period, setPeriod] = useState<PeriodId>('30');
  const [groupBy, setGroupBy] = useState<JournalGroupBy>('strategy');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const filtered = useMemo(() => {
    const sinceMs = period === 'all' ? 0 : nowMs - Number(period) * 86_400_000;
    return filterEntries(Object.values(entries), { source, sinceMs });
  }, [entries, source, period, nowMs]);
  const total = useMemo(() => summarize(filtered), [filtered]);
  const buckets = useMemo<JournalBucket[]>(() => aggregateBy(filtered, groupBy), [filtered, groupBy]);
  const calibration = useMemo<CalibrationRow[]>(() => calibrationRows(filtered), [filtered]);

  return (
    <div className="results-panel">
      <div className="results-panel-filters">
        <div className="copy-feed-seg" role="tablist" aria-label="Source">
          {SOURCES.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={source === id} className={`copy-feed-seg-btn ${source === id ? 'is-on' : ''}`} onClick={() => setSource(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="copy-feed-seg" role="tablist" aria-label="Period">
          {PERIODS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={period === id} className={`copy-feed-seg-btn ${period === id ? 'is-on' : ''}`} onClick={() => setPeriod(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="copy-feed-kpi results-panel-kpi">
        <div><span className="copy-feed-kpi-label">Bets</span><strong>{total.bets}</strong></div>
        <div><span className="copy-feed-kpi-label">Settled · open</span><strong>{total.settled} · {total.pending}</strong></div>
        <div><span className="copy-feed-kpi-label">Stake · USD</span><strong>{usd(total.stakeUsd)}</strong></div>
        <div><span className="copy-feed-kpi-label">Net · USD</span><strong className={tone(total.netUsd)}>{usd(total.netUsd)}</strong></div>
        <div><span className="copy-feed-kpi-label">ROI</span><strong className={tone(total.roiPct)}>{pct(total.roiPct)}</strong></div>
        <div><span className="copy-feed-kpi-label">Hit rate</span><strong>{total.hitRatePct == null ? '—' : `${total.hitRatePct.toFixed(1)}%`}</strong></div>
      </div>

      {loaded && (
        <AiAnalystPanel
          entries={filtered}
          periodLabel={PERIODS.find(([id]) => id === period)?.[1] ?? period}
          sourceLabel={SOURCES.find(([id]) => id === source)?.[1] ?? source}
        />
      )}

      <div className="results-panel-groups" role="tablist" aria-label="Group by">
        <span className="results-panel-groups-label">Group by</span>
        {GROUPS.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={groupBy === g} className={`results-panel-chip ${groupBy === g ? 'is-on' : ''}`} onClick={() => setGroupBy(g)}>
            {GROUP_LABELS[g]}
          </button>
        ))}
      </div>

      {!loaded ? (
        <p className="results-panel-empty">Loading saved results…</p>
      ) : filtered.length === 0 ? (
        <p className="results-panel-empty">
          No bets in this view yet. Bets placed by AutoBet and Copy from version 1.0.340 on are tagged with strategy, profile and settings;
          results appear here once they settle. Older finished bets show up under “Untagged”.
        </p>
      ) : (
        <table className="results-panel-table">
          <thead>
            <tr>
              <th>{GROUP_LABELS[groupBy]}</th>
              <th className="is-num">Bets</th>
              <th className="is-num">Settled</th>
              <th className="is-num">Hit rate</th>
              <th className="is-num">Stake · USD</th>
              <th className="is-num">Net · USD</th>
              <th className="is-num">ROI</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.key}>
                <td>{b.key}</td>
                <td className="is-num">{b.bets}</td>
                <td className="is-num">{b.settled}</td>
                <td className="is-num">{b.hitRatePct == null ? '—' : `${b.hitRatePct.toFixed(0)}%`}</td>
                <td className="is-num">{usd(b.stakeUsd)}</td>
                <td className={`is-num ${tone(b.netUsd)}`}>{usd(b.netUsd)}</td>
                <td className={`is-num ${tone(b.roiPct)}`}>{pct(b.roiPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {loaded && calibration.length > 0 && (
        <section className="results-panel-calibration" aria-label="Calibration">
          <h4 className="results-panel-subtitle">Calibration: do your slips win as often as the odds say?</h4>
          <table className="results-panel-table">
            <thead>
              <tr>
                <th>Slip odds</th>
                <th className="is-num">Slips</th>
                <th className="is-num">Implied hit</th>
                <th className="is-num">Actual hit</th>
                <th className="is-num">Actual ÷ implied</th>
                <th>Verdict</th>
              </tr>
            </thead>
            <tbody>
              {calibration.map((r) => (
                <tr key={r.band}>
                  <td>{r.band}</td>
                  <td className="is-num">{r.slips}</td>
                  <td className="is-num">{r.impliedHitPct.toFixed(1)}%</td>
                  <td className="is-num">{r.actualHitPct.toFixed(1)}%</td>
                  <td className={`is-num ${r.significant ? tone(r.ratio - 1) : ''}`}>{r.ratio.toFixed(2)}</td>
                  <td>
                    {!r.usable
                      ? `too few (need ${CALIBRATION_MIN_SLIPS})`
                      : !r.significant
                        ? 'in line with the odds'
                        : r.ratio > 1
                          ? 'wins more often than priced'
                          : 'wins less often than priced'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="results-panel-note">
            Plain won/lost slips only (no cash-outs, voids or Stake Shield). Implied hit = 1 ÷ odds, so it still contains Stake's margin: a ratio
            just under 1 is normal. The ratio is pulled towards 1 for small samples. Kelly staking in AutoBet uses this table for AutoBet slips
            of the last 90 days.
          </p>
        </section>
      )}
      <p className="results-panel-note">
        ROI = net result / stake of settled bets. Void bets are left out; cash-outs count with their payout. Small samples swing a lot, so judge a
        setting after a few hundred settled bets.
      </p>
      {error && <p className="results-panel-error" role="status">{error}</p>}
    </div>
  );
}
