import { useT } from '../../../../i18n/useT'
import { formatCount } from '../../../Pult/pultFormat'

/** Wie schwer das Ziel laut den Auszahlungstabellen des Slots ist. Nur für Slots, die direkt bei Stake laufen. */
export default function ChallengeDifficultyBadge({ assessment, loading = false, onAnalyze }) {
  const t = useT()
  if (loading) return <span className="hunt-diff"><small>{t('Wird geprüft', 'Checking')}</small></span>
  if (!assessment || assessment.grade === 'error') {
    return (
      <span className="hunt-diff">
        <button type="button" className="kit-link" title={assessment?.hint} onClick={onAnalyze}>{assessment ? t('Noch einmal prüfen', 'Check again') : t('Schwierigkeit prüfen', 'Check difficulty')}</button>
      </span>
    )
  }

  const { grade, expectedSpins, maxMulti } = assessment
  const name = {
    easy: t('Leicht', 'Easy'),
    medium: t('Mittel', 'Medium'),
    hard: t('Schwer', 'Hard'),
    extreme: t('Extrem schwer', 'Extremely hard'),
    impossible: t('Unmöglich', 'Impossible'),
  }[grade]
  if (!name) return <span className="hunt-diff"><small>{t('Keine Daten zur Schwierigkeit', 'No difficulty data')}</small></span>

  const detail =
    grade === 'impossible'
      ? t(`Der Slot zahlt höchstens ${formatCount(maxMulti || 0)}×`, `The slot pays at most ${formatCount(maxMulti || 0)}×`)
      : expectedSpins > 0 && t(`im Schnitt ${formatCount(expectedSpins)} Spins`, `${formatCount(expectedSpins)} spins on average`)
  return <span className={`hunt-diff is-${grade}`}><strong>{name}</strong>{detail && <small>{detail}</small>}</span>
}
