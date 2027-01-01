import { useT } from '../../../../../i18n/useT'
import { Fact } from '../../../../Pult/kit'
import { formatFine, formatFineUsd, formatPercent, formatTimes } from '../../../../Pult/pultFormat'
import { formatScriptSessionDuration, type ScriptSessionStats } from '../scriptEngine/scriptSessionStats'

/** Kennzahlen eines Laufs, für Automatik und Code-Modus. */
export default function SessionFacts({ stats }: { stats: ScriptSessionStats }) {
  const t = useT()
  const some = (value: number, text: string) => (value > 0 ? text : '—')
  return (
    <dl className="kit-facts">
      <Fact label={t('Ergebnis', 'Result')} tone={stats.profit >= 0 ? 'up' : 'down'}>{formatFineUsd(stats.profit, true)}</Fact>
      <Fact label={t('Umsatz', 'Wagered')}>{formatFineUsd(stats.totalWagered)}</Fact>
      <Fact label={t('Einsätze', 'Bets')}>{stats.bets}</Fact>
      <Fact label={t('Gewonnen', 'Won')}>{formatPercent(stats.bets ? (stats.wins / stats.bets) * 100 : 0)}</Fact>
      {stats.rtp > 0 && <Fact label={t('Auszahlung', 'Payout')}>{formatPercent(stats.rtp * 100)}</Fact>}
      <Fact label={t('Bester Multiplikator', 'Best multiplier')}>{some(stats.maxMulti, formatTimes(stats.maxMulti))}</Fact>
      <Fact label={t('Beste Runde', 'Best round')}>{some(stats.maxRoundProfitUsd, formatFineUsd(stats.maxRoundProfitUsd, true))}</Fact>
      <Fact label={t('Höchster Einsatz', 'Highest stake')}>{some(stats.maxBetUsd, formatFineUsd(stats.maxBetUsd))}</Fact>
      <Fact label={t('Längste Gewinnserie', 'Longest win streak')}>{some(stats.longestWinStreak, String(stats.longestWinStreak))}</Fact>
      {stats.longestB2bStreak > 0 && <Fact label={t('Längste Kette', 'Longest chain')}>{stats.longestB2bStreak}{stats.maxB2bMulti > 1.001 ? `, ${formatTimes(stats.maxB2bMulti)}` : ''}</Fact>}
      {stats.b2bSecuredUsd > 0 && <Fact label={t('Gesichert', 'Secured')}>{formatFineUsd(stats.b2bSecuredUsd)}</Fact>}
      <Fact label={t('Zeit', 'Time')}>{formatScriptSessionDuration(stats.sessionElapsedMs)}</Fact>
      <Fact label={t('Einsätze pro Sekunde', 'Bets per second')}>{some(stats.betsPerSec, formatFine(stats.betsPerSec))}</Fact>
    </dl>
  )
}
