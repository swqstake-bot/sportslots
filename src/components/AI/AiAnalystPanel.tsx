import { useAutoBetStore } from '../../store/autoBetStore';
import { useProfilesStore } from '../../store/profilesStore';
import type { BetJournalEntry } from '../../utils/betJournal';
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch';
import { buildAnalystInput } from '../../utils/journalAiSummary';
import { AiChangesPreview } from './AiChangesPreview';
import { AiError, AiKeyHint, AiMeta } from './AiCommon';
import { useAiRun } from './useAiRun';

interface AnalystAnswer {
  headline: string;
  sections: Array<{ title: string; points: string[] }>;
  suggestions: Array<{ title: string; detail: string; profile: string; changes: ProposedChange[] }>;
  dataQuality: string;
}

const PROFILE_KEYS = ['strategy', 'sportSlug', 'gameType', 'minOdds', 'maxOdds', 'minLegs', 'maxLegs', 'stakeMode', 'amount', 'onlyToday'] as const;

/** K1 — AI analyst for the Results tab. Gets the app's aggregates for the current filter, never the raw history. */
export function AiAnalystPanel({ entries, periodLabel, sourceLabel }: { entries: BetJournalEntry[]; periodLabel: string; sourceLabel: string }) {
  const ai = useAiRun<AnalystAnswer>('results-analyst');
  const lastLoaded = useProfilesStore((s) => s.lastLoaded.autobet);
  const settled = entries.filter((e) => e.result !== 'pending' && e.result !== 'void').length;

  const analyse = () => {
    const profiles = useProfilesStore.getState().profiles.slice(0, 20).map((p) => ({
      name: p.name,
      autoBet: p.autoBet ? Object.fromEntries(PROFILE_KEYS.map((k) => [k, p.autoBet?.[k]])) : null,
      shield: p.autoBet?.stakeShield?.enabled ?? null,
    }));
    void ai.run({
      ...buildAnalystInput(entries, { periodLabel, sourceLabel }),
      currentAutoBetSettings: settingsForAi(useAutoBetStore.getState().settings),
      currentProfile: useProfilesStore.getState().lastLoaded.autobet || null,
      savedProfiles: profiles,
      settingsCatalog: settingsCatalog(),
    });
  };

  return (
    <section className="ai-panel" aria-label="AI analysis">
      <div className="ai-panel-head">
        <div>
          <h3><span className="ai-badge">AI</span>Analyse these results</h3>
          <p>
            {settled} settled slip(s) in this view ({sourceLabel}, {periodLabel}). The AI gets the app's totals, breakdowns and calibration, not your raw history.
          </p>
        </div>
        {ai.hasKey !== false && (
          <button type="button" className="sports-secondary-btn" disabled={ai.running || settled === 0} onClick={analyse}>
            {ai.running ? 'Analysing…' : 'Analyse with AI'}
          </button>
        )}
      </div>
      {ai.hasKey === false && <AiKeyHint />}
      {settled > 0 && settled < 100 && ai.hasKey !== false && !ai.data && (
        <p className="ai-muted">Fewer than 100 settled slips: the analysis will be cautious, patterns may still be chance.</p>
      )}
      <AiError error={ai.error} />
      {ai.data && (
        <>
          <p className="ai-summary">{ai.data.headline}</p>
          {ai.data.sections.map((s, i) => (
            <div className="ai-section" key={i}>
              <h4>{s.title}</h4>
              <ul className="ai-list">{s.points.map((p, j) => <li key={j}>{p}</li>)}</ul>
            </div>
          ))}
          {ai.data.suggestions.length > 0 && (
            <div className="ai-section">
              <h4>Suggestions</h4>
              {ai.data.suggestions.map((s, i) => (
                <div className="ai-suggestion" key={i}>
                  <strong>{s.title}{s.profile ? ` · profile "${s.profile}"` : ''}</strong>
                  <span className="ai-muted">{s.detail}</span>
                  {s.profile && s.profile !== lastLoaded && s.changes.length > 0 && (
                    <span className="ai-muted">Load profile "{s.profile}" in AutoBet first: Apply changes the current AutoBet settings.</span>
                  )}
                  {s.changes.length > 0 && <AiChangesPreview changes={s.changes} />}
                </div>
              ))}
            </div>
          )}
          <p className="ai-muted">{ai.data.dataQuality}</p>
        </>
      )}
      <AiMeta costUsd={ai.costUsd} model={ai.data ? ai.model : null} />
    </section>
  );
}
