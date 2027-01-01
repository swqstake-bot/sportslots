import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useUserStore } from '../../store/userStore'
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch'
import { formatClock } from '../Pult/pultFormat'
import { AiChangesPreview } from './AiChangesPreview'
import { AiBox, AiList } from './AiCommon'
import { useAiRun } from './useAiRun'

interface DiagnoseAnswer {
  summary: string
  causes: Array<{ title: string; detail: string; weight: 'high' | 'medium' | 'low' }>
  changes: ProposedChange[]
  notes: string
}

/** Warum AutoBet nichts findet: Zähler des letzten Suchlaufs, Einstellungen und Protokoll gehen an die KI. */
export function AiDiagnosePanel({ sportSlugs }: { sportSlugs?: string[] }) {
  const t = useT()
  const lastScan = useAutoBetStore((s) => s.lastScan)
  const logs = useAutoBetStore((s) => s.logs)
  const ai = useAiRun<DiagnoseAnswer>('autobet-diagnose')
  const weights = { high: t('wichtig', 'major'), medium: t('mittel', 'medium'), low: t('klein', 'minor') }

  const explain = () => {
    const state = useAutoBetStore.getState()
    void ai.run({
      now: new Date().toString(),
      autoBetRunning: state.isRunning,
      openSportBets: useUserStore.getState().activeBets.length,
      lastScan: lastScan ? { ...lastScan, at: new Date(lastScan.at).toString() } : 'No scan counters yet (AutoBet has not finished a scan since the app started).',
      settings: settingsForAi(state.settings),
      tournamentScope: Boolean(state.settings.eventTournamentSlug || state.settings.eventTournamentUrl),
      settingsCatalog: settingsCatalog(),
      sportSlugs: sportSlugs || [],
      recentLog: state.logs.slice(0, 30).map((log) => `${formatClock(log.timestamp)} [${log.type}] ${log.message}`),
    })
  }

  const empty = !lastScan && logs.length === 0

  return (
    <AiBox ai={ai} title={t('Warum findet AutoBet nichts?', 'Why does AutoBet find nothing?')} info={t('Erklärt den letzten Suchlauf und schlägt Änderungen an den Einstellungen vor.', 'Explains the last scan and proposes setting changes.')}>
      {empty
        ? <p>{t('Starte AutoBet einmal. Nach dem ersten Suchlauf gibt es etwas zu erklären.', 'Start AutoBet once. After the first scan there is something to explain.')}</p>
        : <button type="button" className="pult-btn" disabled={ai.running} onClick={explain}>{ai.running ? t('Wird geprüft…', 'Checking…') : t('Erklären lassen', 'Explain')}</button>}
      {ai.data && (
        <>
          <p>{ai.data.summary}</p>
          <AiList title={t('Gründe', 'Reasons')} items={ai.data.causes.map((cause) => <><strong>{cause.title}</strong> ({weights[cause.weight] ?? cause.weight}): {cause.detail}</>)} />
          {ai.data.changes.length > 0 && <AiChangesPreview changes={ai.data.changes} sportSlugs={sportSlugs} />}
          {ai.data.notes && <p className="kit-note">{ai.data.notes}</p>}
        </>
      )}
    </AiBox>
  )
}
