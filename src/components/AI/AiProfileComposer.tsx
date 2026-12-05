import { useState } from 'react';
import { useAutoBetStore } from '../../store/autoBetStore';
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch';
import { AiChangesPreview } from './AiChangesPreview';
import { AiError, AiKeyHint, AiMeta } from './AiCommon';
import { useAiRun } from './useAiRun';

interface ProfileAnswer {
  summary: string;
  changes: ProposedChange[];
  unmapped: string[];
  assumptions: string[];
  profileName: string;
}

const EXAMPLE = 'e.g. "Tennis today, odds 1.3 to 1.6 per leg, 3 legs, max 2 $ per slip, stop at −20 $"';

/** K2 — describe a profile in one sentence; the AI turns it into AutoBet setting changes to review. */
export function AiProfileComposer({ sports }: { sports: Array<{ name: string; slug: string }> }) {
  const [text, setText] = useState('');
  const ai = useAiRun<ProfileAnswer>('autobet-profile');
  const sportSlugs = sports.map((s) => s.slug);

  const build = () => {
    const settings = useAutoBetStore.getState().settings;
    void ai.run({
      description: text.trim(),
      today: new Date().toDateString(),
      currentSettings: settingsForAi(settings),
      settingsCatalog: settingsCatalog(),
      sports: sports.map((s) => ({ slug: s.slug, name: s.name })),
    });
  };

  return (
    <section className="copy-feed-block">
      <div className="ai-panel-head">
        <div>
          <h3 className="copy-feed-kicker"><span className="ai-badge">AI</span>Describe a profile</h3>
          <p className="sports-section-hint">Write what AutoBet should do; you review every change before it is applied.</p>
        </div>
      </div>
      {ai.hasKey === false ? (
        <AiKeyHint />
      ) : (
        <>
          <textarea
            className="ai-textarea"
            value={text}
            maxLength={600}
            placeholder={EXAMPLE}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="ai-actions">
            <button type="button" className="sports-secondary-btn" disabled={ai.running || text.trim().length < 5} onClick={build}>
              {ai.running ? 'Building…' : 'Build profile'}
            </button>
          </div>
        </>
      )}
      <AiError error={ai.error} />
      {ai.data && (
        <div className="ai-panel">
          <p className="ai-summary">{ai.data.summary}</p>
          <AiChangesPreview changes={ai.data.changes} sportSlugs={sportSlugs} profileName={ai.data.profileName} />
          {ai.data.unmapped.length > 0 && (
            <div className="ai-section">
              <h4>Not possible with AutoBet settings</h4>
              <ul className="ai-list">{ai.data.unmapped.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </div>
          )}
          {ai.data.assumptions.length > 0 && (
            <div className="ai-section">
              <h4>Assumptions</h4>
              <ul className="ai-list">{ai.data.assumptions.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </div>
          )}
          <AiMeta costUsd={ai.costUsd} model={ai.model} />
        </div>
      )}
      {!ai.data && ai.costUsd != null && <AiMeta costUsd={ai.costUsd} model={null} />}
    </section>
  );
}
