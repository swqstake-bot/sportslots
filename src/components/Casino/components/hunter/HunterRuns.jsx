import { memo } from 'react'
import { useT } from '../../../../i18n/useT'
import { formatCount, formatFineUsd, formatNet, formatTarget, formatTimes, formatUsd, netTone } from '../../../Pult/pultFormat'
import { formatStakeShareBetId, stakeBetModalShareUrl } from '../../utils/stakeBetShareId'
import { minorToUsd } from '../../utils/hunterHubFeedDisplay'

function statusText(t, status) {
  const texts = {
    running: t('Läuft', 'Running'),
    target_hit: t('Ziel erreicht', 'Target hit'),
    completed: t('Schon vergeben', 'Already claimed'),
    stop_loss: t('Verlustgrenze erreicht', 'Loss limit reached'),
    stop_profit: t('Gewinnziel erreicht', 'Profit target reached'),
    insufficient_balance: t('Guthaben reicht nicht', 'Balance too low'),
    failed: t('Abgebrochen, siehe Protokoll', 'Failed, see log'),
  }
  return texts[status] || t('Gestoppt', 'Stopped')
}

/** Ein Lauf als Tabellenzeile. */
const RunRow = memo(function RunRow({ run, rates, onStop, onRestart, onRemove }) {
  const t = useT()
  const running = run.status === 'running'
  const best = Math.max(Number(run.bestMultiRun) || 0, run.topMulti || 0)
  const link = best > 0 ? stakeBetModalShareUrl(formatStakeShareBetId(run.bestBetId)) : null
  const currency = String(run.runCurrency || '').toUpperCase()

  return (
    <tr className={running ? 'is-live' : undefined}>
      <td>
        {run.slotName}
        <small>{[statusText(t, run.status), currency, run.prizeDisplay && run.prizeDisplay !== '—' ? `${t('Preis', 'Prize')} ${run.prizeDisplay}` : ''].filter(Boolean).join(', ')}</small>
      </td>
      <td>{Number(run.targetMultiplier) > 0 ? formatTarget(Number(run.targetMultiplier)) : t('Ohne Ziel', 'No target')}</td>
      <td>
        {best > 0 ? formatTimes(best) : '—'}
        {link && <small><button type="button" className="kit-link" onClick={() => void navigator.clipboard?.writeText(link).catch(() => {})}>{t('Link kopieren', 'Copy link')}</button></small>}
      </td>
      <td>{formatCount(run.spins || 0)}<small>{run.currentBet ? t(`je ${formatFineUsd(minorToUsd(run.currentBet, run.runCurrency, rates))}`, `at ${formatFineUsd(minorToUsd(run.currentBet, run.runCurrency, rates))}`) : ''}</small></td>
      <td>{formatUsd(run.wageredUsd || 0)}</td>
      <td className={`pult-net is-${netTone(run.wonUsd)}`}>{formatNet(run.wonUsd || 0)}</td>
      <td className="hunt-acts">
        {running
          ? <button type="button" className="pult-btn is-quiet" title={t('Nach dem laufenden Spin', 'After the current spin')} onClick={() => onStop(run.id)}>{t('Stoppen', 'Stop')}</button>
          : <button type="button" className="pult-btn is-quiet" disabled={run.status === 'completed'} onClick={() => onRestart(run.id)}>{t('Neu starten', 'Restart')}</button>}
        <button type="button" className="pult-icon-btn" aria-label={t(`${run.slotName} entfernen`, `Remove ${run.slotName}`)} title={running ? t('Stoppen und entfernen', 'Stop and remove') : t('Entfernen', 'Remove')} onClick={() => onRemove(run.id)}>×</button>
      </td>
    </tr>
  )
})

export function HunterRuns({ runs, runningCount, maxParallel, rates, onStop, onRestart, onRemove, onClearDone }) {
  const t = useT()
  return (
    <section className="kit-panel">
      <div className="kit-head">
        <h2>{t('Läufe', 'Runs')}{runningCount > 0 && <small>{t(`${runningCount} von höchstens ${maxParallel} aktiv`, `${runningCount} of at most ${maxParallel} active`)}</small>}</h2>
        {runs.length > runningCount && <button type="button" className="pult-btn is-quiet" onClick={onClearDone}>{t('Beendete entfernen', 'Remove finished')}</button>}
      </div>
      <div className="kit-scroll">
        <table className="kit-table">
          <thead><tr><th>Slot</th><th>{t('Ziel', 'Target')}</th><th>{t('Bester', 'Best')}</th><th>Spins</th><th>{t('Umsatz', 'Wagered')}</th><th>{t('Ergebnis', 'Result')}</th><th aria-label={t('Aktionen', 'Actions')} /></tr></thead>
          <tbody>{runs.map((run) => <RunRow key={run.id} run={run} rates={rates} onStop={onStop} onRestart={onRestart} onRemove={onRemove} />)}</tbody>
        </table>
      </div>
    </section>
  )
}
