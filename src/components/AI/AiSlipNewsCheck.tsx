import { useMemo } from 'react';
import type { SportBet } from '../../store/userStore';
import { buildNewsCheckInput, newsCheckCacheKey } from '../../utils/slipNewsInput';
import { openExternalUrl } from '../../utils/openExternalUrl';
import { AiError, AiKeyHint, AiMeta } from './AiCommon';
import { useAiRun } from './useAiRun';

interface NewsAnswer {
  summary: string;
  legs: Array<{
    index: number;
    verdict: 'ok' | 'caution' | 'risk' | 'unknown';
    headline: string;
    points: string[];
    sources: Array<{ title: string; url: string }>;
  }>;
  notes: string;
}

const NEWS_CACHE_MS = 3 * 60 * 60 * 1000;
const VERDICT_LABEL: Record<string, string> = { ok: 'OK', caution: 'Caution', risk: 'Risk', unknown: 'No info' };
const VERDICT_ORDER: Record<string, number> = { risk: 0, caution: 1, unknown: 2, ok: 3 };

/** K5 — searches current news (injuries, lineups, postponements) for the open legs of one slip. Advice only. */
export function AiSlipNewsCheck({ bet }: { bet: SportBet }) {
  const input = useMemo(() => buildNewsCheckInput(bet), [bet]);
  const ai = useAiRun<NewsAnswer>('slip-news-check', { scope: 'news', key: newsCheckCacheKey(bet), maxAgeMs: NEWS_CACHE_MS });
  if (input.openLegs === 0) return null;

  const legs = [...(ai.data?.legs || [])].sort((a, b) => (VERDICT_ORDER[a.verdict] ?? 9) - (VERDICT_ORDER[b.verdict] ?? 9));
  const counts = legs.reduce<Record<string, number>>((acc, l) => ({ ...acc, [l.verdict]: (acc[l.verdict] || 0) + 1 }), {});
  const countText = (['risk', 'caution', 'unknown', 'ok'] as const)
    .filter((v) => counts[v])
    .map((v) => `${counts[v]} ${VERDICT_LABEL[v]}`)
    .join(' · ');
  const legByIndex = new Map(input.legs.map((l) => [l.index, l]));

  return (
    <div className="ai-news">
      <div className="ai-panel-head">
        <div>
          <h3><span className="ai-badge">AI</span>News check</h3>
          <p>
            Searches the web for injuries, lineups and postponements for {input.legs.length} open leg(s)
            {input.skippedLegs > 0 ? ` (first ${input.legs.length} of ${input.openLegs})` : ''}. Costs more than other AI tools because of the web search.
          </p>
        </div>
        {ai.hasKey !== false && (
          <button
            type="button"
            className="sports-secondary-btn"
            disabled={ai.running}
            onClick={() => void ai.run({ now: input.now, legs: input.legs })}
          >
            {ai.running ? 'Searching…' : ai.data ? 'Check again' : 'Check news'}
          </button>
        )}
      </div>
      {ai.hasKey === false && <AiKeyHint />}
      {ai.running && <p className="ai-muted">This can take a minute.</p>}
      <AiError error={ai.error} />
      {ai.data && (
        <details className="ai-news-details" open={Boolean(counts.risk || counts.caution)}>
          <summary>
            <span className="ai-summary">{ai.data.summary}</span>
            {countText && <span className="ai-weight">{countText}</span>}
          </summary>
          <ul className="ai-news-legs">
            {legs.map((l) => {
              const leg = legByIndex.get(l.index);
              return (
                <li key={l.index} className={`ai-news-leg ai-news-leg--${l.verdict}`}>
                  <div>
                    <span className={`ai-verdict ai-verdict--${l.verdict}`}>{VERDICT_LABEL[l.verdict] || l.verdict}</span>
                    <strong>{leg ? `${leg.pick} · ${leg.fixture}` : `Leg ${l.index + 1}`}</strong>
                  </div>
                  <p className="ai-muted">{l.headline}</p>
                  {l.points.length > 0 && <ul className="ai-list">{l.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
                  {l.sources.length > 0 && (
                    <p className="ai-news-sources">
                      {l.sources.slice(0, 4).map((s, i) => (
                        <button key={i} type="button" className="ai-link" title={s.url} onClick={() => openExternalUrl(s.url)}>
                          {s.title || s.url}
                        </button>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {ai.data.notes && <p className="ai-muted">{ai.data.notes}</p>}
        </details>
      )}
      {ai.cachedAt != null && <p className="ai-meta">Checked {new Date(ai.cachedAt).toLocaleTimeString()} (saved answer, no new cost).</p>}
      {(ai.data || ai.costUsd != null) && <AiMeta costUsd={ai.costUsd} model={ai.data ? ai.model : null} />}
    </div>
  );
}
