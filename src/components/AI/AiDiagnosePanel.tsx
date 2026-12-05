import { useAutoBetStore } from '../../store/autoBetStore';
import { useUserStore } from '../../store/userStore';
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch';
import { AiChangesPreview } from './AiChangesPreview';
import { AiError, AiKeyHint, AiMeta } from './AiCommon';
import { useAiRun } from './useAiRun';

interface DiagnoseAnswer {
  summary: string;
  causes: Array<{ title: string; detail: string; weight: 'high' | 'medium' | 'low' }>;
  changes: ProposedChange[];
  notes: string;
}

/** K4 — "Why does AutoBet find nothing?": sends the last scan's counters, settings and log lines to the AI. */
export function AiDiagnosePanel({ sportSlugs }: { sportSlugs?: string[] }) {
  const lastScan = useAutoBetStore((s) => s.lastScan);
  const logs = useAutoBetStore((s) => s.logs);
  const ai = useAiRun<DiagnoseAnswer>('autobet-diagnose');

  const explain = () => {
    const state = useAutoBetStore.getState();
    void ai.run({
      now: new Date().toString(),
      autoBetRunning: state.isRunning,
      openSportBets: useUserStore.getState().activeBets.length,
      lastScan: lastScan
        ? { ...lastScan, at: new Date(lastScan.at).toString() }
        : 'No scan counters yet (AutoBet has not finished a scan since the app started).',
      settings: settingsForAi(state.settings),
      tournamentScope: Boolean(state.settings.eventTournamentSlug || state.settings.eventTournamentUrl),
      settingsCatalog: settingsCatalog(),
      sportSlugs: sportSlugs || [],
      recentLog: state.logs.slice(0, 30).map((l) => `${new Date(l.timestamp).toLocaleTimeString()} [${l.type}] ${l.message}`),
    });
  };

  const noData = !lastScan && logs.length === 0;

  return (
    <div className="ai-panel">
      <div className="ai-panel-head">
        <div>
          <h3><span className="ai-badge">AI</span>Why does AutoBet find nothing?</h3>
          <p>Explains the last scan from its rejection counters and the activity log, and proposes setting changes.</p>
        </div>
        {ai.hasKey !== false && (
          <button type="button" className="sports-secondary-btn" disabled={ai.running || noData} onClick={explain}>
            {ai.running ? 'Analysing…' : 'Explain with AI'}
          </button>
        )}
      </div>
      {ai.hasKey === false && <AiKeyHint />}
      {noData && ai.hasKey !== false && <p className="ai-muted">Start AutoBet once; after the first scan there is something to explain.</p>}
      <AiError error={ai.error} />
      {ai.data && (
        <>
          <p className="ai-summary">{ai.data.summary}</p>
          {ai.data.causes.length > 0 && (
            <ul className="ai-list">
              {ai.data.causes.map((c, i) => (
                <li key={i}>
                  <strong>{c.title}</strong>
                  <span className="ai-weight">{c.weight}</span>
                  <div>{c.detail}</div>
                </li>
              ))}
            </ul>
          )}
          {ai.data.changes.length > 0 && <AiChangesPreview changes={ai.data.changes} sportSlugs={sportSlugs} />}
          {ai.data.notes && <p className="ai-muted">{ai.data.notes}</p>}
        </>
      )}
      <AiMeta costUsd={ai.costUsd} model={ai.data ? ai.model : null} />
    </div>
  );
}
