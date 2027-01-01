import { useEffect, useMemo, useState } from 'react'
import { useT } from '../../i18n/useT'
import { useBetJournalStore } from '../../store/betJournalStore'
import { aggregateBy, filterEntries, summarize, type JournalGroupBy, type JournalSource } from '../../utils/betJournal'
import { calibrationRows, CALIBRATION_MIN_SLIPS, type CalibrationRow } from '../../utils/calibration'
import { AiAnalystPanel } from '../AI/AiAnalystPanel'
import { Fact, Pick, Segment } from '../Pult/kit'
import { formatCount, formatNet, formatPercent, formatTimes, formatUsd, netTone } from '../Pult/pultFormat'
import { bucketText, groupText } from './sportText'

type Period = '7' | '30' | '90' | 'all'

const GROUPS: JournalGroupBy[] = ['strategy', 'profile', 'sport', 'legs', 'odds', 'shield', 'live', 'weekday', 'source']

const percent = (value: number | null) => (value == null ? '—' : formatPercent(value))
const signed = (value: number | null) => (value == null ? '—' : `${value > 0 ? '+' : ''}${formatPercent(value)}`)

/** Was die gesetzten Scheine gebracht haben. */
export function ResultsPanel() {
  const t = useT()
  const { entries, loaded, error } = useBetJournalStore()
  const [source, setSource] = useState<JournalSource | 'all'>('autobet')
  const [period, setPeriod] = useState<Period>('30')
  const [groupBy, setGroupBy] = useState<JournalGroupBy>('strategy')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const filtered = useMemo(() => filterEntries(Object.values(entries), { source, sinceMs: period === 'all' ? 0 : now - Number(period) * 86_400_000 }), [entries, source, period, now])
  const total = useMemo(() => summarize(filtered), [filtered])
  const buckets = useMemo(() => aggregateBy(filtered, groupBy), [filtered, groupBy])
  const calibration = useMemo(() => calibrationRows(filtered), [filtered])

  const sources = [['autobet', 'AutoBet'], ['copy', t('Kopiert', 'Copied')], ['untagged', t('Von Hand', 'By hand')], ['all', t('Alle', 'All')]] as const
  const periods = [['7', t('7 Tage', '7 days')], ['30', t('30 Tage', '30 days')], ['90', t('90 Tage', '90 days')], ['all', t('Gesamt', 'All time')]] as const

  return (
    <div className="kit kit-main">
      <div className="kit-bar result-filters">
        <Segment of={[source, setSource]} options={sources} label={t('Herkunft', 'Source')} />
        <Segment of={[period, setPeriod]} options={periods} label={t('Zeitraum', 'Period')} />
      </div>
      {error && <p className="kit-alert" role="status">{error}</p>}
      {!loaded ? (
        <p className="kit-empty">{t('Ergebnisse werden geladen…', 'Loading results…')}</p>
      ) : filtered.length === 0 ? (
        <section className="kit-panel"><p className="kit-empty">{t('In dieser Ansicht gibt es noch keinen Schein. Scheine von AutoBet und Kopieren erscheinen hier, sobald sie gesetzt sind.', 'No slip in this view yet. Slips from AutoBet and Copy appear here once they are placed.')}</p></section>
      ) : (
        <>
          <section className="kit-panel">
            <dl className="kit-facts">
              <Fact label={t('Ergebnis', 'Result')}><span className={`is-${netTone(total.netUsd)}`}>{formatNet(total.netUsd)}</span></Fact>
              <Fact label={t('Rendite', 'Return')}><span className={`is-${netTone(total.roiPct)}`}>{signed(total.roiPct)}</span></Fact>
              <Fact label={t('Einsatz', 'Staked')}>{formatUsd(total.stakeUsd)}</Fact>
              <Fact label={t('Trefferquote', 'Hit rate')}>{percent(total.hitRatePct)}</Fact>
              <Fact label={t('Abgerechnet', 'Settled')}>{formatCount(total.settled)}<small>{t(`${formatCount(total.pending)} offen`, `${formatCount(total.pending)} open`)}</small></Fact>
            </dl>
          </section>

          <section className="kit-panel">
            <div className="kit-head">
              <h2>{t('Aufgeteilt', 'Breakdown')}</h2>
              <Pick of={[groupBy, setGroupBy]} label={t('Nach', 'By')} options={GROUPS.map((id) => [id, groupText(t, id)] as const)} />
            </div>
            <div className="kit-scroll">
              <table className="kit-table">
                <thead><tr><th>{groupText(t, groupBy)}</th><th>{t('Scheine', 'Slips')}</th><th>{t('Abgerechnet', 'Settled')}</th><th>{t('Trefferquote', 'Hit rate')}</th><th>{t('Einsatz', 'Staked')}</th><th>{t('Ergebnis', 'Result')}</th><th>{t('Rendite', 'Return')}</th></tr></thead>
                <tbody>
                  {buckets.map((row) => (
                    <tr key={row.key}>
                      <td>{bucketText(t, groupBy, row.key)}</td>
                      <td>{formatCount(row.bets)}</td>
                      <td>{formatCount(row.settled)}</td>
                      <td>{percent(row.hitRatePct)}</td>
                      <td>{formatUsd(row.stakeUsd)}</td>
                      <td className={`is-${netTone(row.netUsd)}`}>{formatNet(row.netUsd)}</td>
                      <td className={`is-${netTone(row.roiPct)}`}>{signed(row.roiPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="kit-note">{t('Rendite ist das Ergebnis geteilt durch den Einsatz der abgerechneten Scheine. Stornierte Scheine zählen nicht. Aussagekräftig wird das erst nach einigen Hundert Scheinen.', 'Return is the result divided by the stake of settled slips. Void slips do not count. It only becomes meaningful after a few hundred slips.')}</p>
          </section>

          {calibration.length > 0 && <Calibration rows={calibration} />}
          <AiAnalystPanel entries={filtered} periodLabel={periods.find(([id]) => id === period)![1]} sourceLabel={sources.find(([id]) => id === source)![1]} />
        </>
      )}
    </div>
  )
}

function Calibration({ rows }: { rows: CalibrationRow[] }) {
  const t = useT()
  const verdict = (row: CalibrationRow) => {
    if (!row.usable) return t(`zu wenige, mindestens ${CALIBRATION_MIN_SLIPS}`, `too few, needs ${CALIBRATION_MIN_SLIPS}`)
    if (!row.significant) return t('wie erwartet', 'as expected')
    return row.ratio > 1 ? t('öfter als erwartet', 'more often than expected') : t('seltener als erwartet', 'less often than expected')
  }
  return (
    <section className="kit-panel">
      <div className="kit-head"><h2>{t('Treffen deine Scheine so oft, wie die Quote verspricht?', 'Do your slips win as often as the odds promise?')}</h2></div>
      <div className="kit-scroll">
        <table className="kit-table">
          <thead><tr><th>{t('Gesamtquote', 'Total odds')}</th><th>{t('Scheine', 'Slips')}</th><th>{t('Erwartet', 'Expected')}</th><th>{t('Getroffen', 'Won')}</th><th>{t('Verhältnis', 'Ratio')}</th><th className="is-left">{t('Urteil', 'Verdict')}</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.band}>
                <td>{bucketText(t, 'odds', row.band)}</td>
                <td>{formatCount(row.slips)}</td>
                <td>{formatPercent(row.impliedHitPct)}</td>
                <td>{formatPercent(row.actualHitPct)}</td>
                <td className={row.significant ? `is-${netTone(row.ratio - 1)}` : undefined}>{formatTimes(row.ratio)}</td>
                <td className="is-left">{verdict(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="kit-note">{t('Nur normal gewonnene und verlorene Scheine. Etwas unter 1× ist üblich, weil in der Quote die Marge von Stake steckt. Der Kelly-Einsatz rechnet mit dieser Tabelle.', 'Only slips that were simply won or lost. Slightly below 1× is normal because the odds contain Stake’s margin. Kelly staking uses this table.')}</p>
    </section>
  )
}
