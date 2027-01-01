import { useT } from '../../../../i18n/useT'
import { formatTarget, formatUsd } from '../../../Pult/pultFormat'
import ChallengeDifficultyBadge from '../challengeHub/ChallengeDifficultyBadge'

/** Wartende Challenges in Startreihenfolge. `rows`: { runId, challenge, prize, currency }. */
export function HunterQueue({ rows, full, currencies, onCurrency, onStart, onRemove, onClear, difficulty, difficultyLoading, onAnalyze }) {
  const t = useT()
  return (
    <section className="kit-panel">
      <div className="kit-head">
        <h2>{t('Warteschlange', 'Queue')}<small>{rows.length}</small></h2>
        <button type="button" className="pult-btn is-quiet" disabled={full} title={full ? t('Es laufen schon so viele, wie erlaubt sind.', 'The maximum number of runs is already active.') : undefined} onClick={() => onStart(rows[0].runId)}>{t('Nächste starten', 'Start next')}</button>
        <button type="button" className="pult-btn is-quiet" onClick={onClear}>{t('Leeren', 'Clear')}</button>
      </div>
      <div className="kit-scroll hunt-list">
        <table className="kit-table">
          <tbody>
            {rows.map(({ runId, challenge, prize, currency }) => (
              <tr key={runId}>
                <td>{challenge.gameName || challenge.gameSlug}{prize && prize !== '—' && <small>{t('Preis', 'Prize')} {prize}</small>}</td>
                <td>{challenge.beatLeader ? '>' : ''}{Number(challenge.targetMultiplier) > 0 ? formatTarget(Number(challenge.targetMultiplier)) : t('Ohne Ziel', 'No target')}<small>{t('ab', 'from')} {formatUsd(Number(challenge.minBetUsd) || 0)}</small></td>
                <td><ChallengeDifficultyBadge assessment={difficulty[challenge.id]} loading={difficultyLoading.has(challenge.id)} onAnalyze={() => onAnalyze(challenge, { force: true })} /></td>
                {currencies && (
                  <td>
                    <select value={currency || ''} aria-label={t('Spielwährung', 'Game currency')} title={t('Spielwährung', 'Game currency')} onChange={(e) => onCurrency(runId, e.target.value || null)}>
                      <option value="">{t('Automatisch', 'Automatic')}</option>
                      {currencies.map((code) => <option key={code} value={code}>{code.toUpperCase()}</option>)}
                    </select>
                  </td>
                )}
                <td className="hunt-acts"><button type="button" className="pult-icon-btn" aria-label={t(`${challenge.gameName || challenge.gameSlug} entfernen`, `Remove ${challenge.gameName || challenge.gameSlug}`)} onClick={() => onRemove(runId)}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
