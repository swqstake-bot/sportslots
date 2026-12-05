import { useCallback, useState } from 'react';
import { fetchSportsPromotions, type SportsPromotion } from '../../services/sportsPromotions';
import { useAutoBetStore } from '../../store/autoBetStore';
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch';
import { AiChangesPreview } from './AiChangesPreview';
import { AiError, AiKeyHint, AiMeta } from './AiCommon';
import { useAiRun } from './useAiRun';
import { openExternalUrl } from '../../utils/openExternalUrl';

interface PromoAnswer {
  summary: string;
  promoType: string;
  requirements: Array<{ label: string; value: string }>;
  autoBetFit: 'good' | 'partial' | 'manual-only';
  autoBetFitReason: string;
  changes: ProposedChange[];
  profileName: string;
  manualSteps: string[];
  warnings: string[];
  unclear: string[];
}

const PROMO_CACHE_MS = 30 * 24 * 60 * 60 * 1000;
const FIT_LABEL: Record<string, string> = {
  good: 'AutoBet can do this',
  partial: 'AutoBet can do part of it',
  'manual-only': 'Manual only',
};

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function PromoCard({ promo, sports }: { promo: SportsPromotion; sports: Array<{ name: string; slug: string }> }) {
  const [showText, setShowText] = useState(false);
  const ai = useAiRun<PromoAnswer>('promo-reader', { scope: 'promo', key: `${promo.slug}:${promo.textHash}`, maxAgeMs: PROMO_CACHE_MS });

  const read = () => {
    void ai.run({
      promotion: {
        title: promo.title,
        summary: promo.summary,
        category: promo.category,
        start: promo.start,
        end: promo.end,
        overview: promo.overviewText,
        terms: promo.termsText,
      },
      currentSettings: settingsForAi(useAutoBetStore.getState().settings),
      settingsCatalog: settingsCatalog(),
      sports: sports.map((s) => ({ slug: s.slug, name: s.name })),
    });
  };

  const dates = [promo.upcoming && promo.start ? `starts ${formatDate(promo.start)}` : '', promo.end ? `until ${formatDate(promo.end)}` : '']
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="ai-promo">
      <div className="ai-panel-head">
        <div>
          <h3>
            {promo.title}
            {promo.category === 'esports' && <span className="ai-weight">esports</span>}
          </h3>
          <p>{[promo.summary, dates].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="ai-actions">
          <button type="button" className="ai-link" onClick={() => setShowText((v) => !v)}>
            {showText ? 'Hide text' : 'Show text'}
          </button>
          <button type="button" className="ai-link" onClick={() => openExternalUrl(promo.url)}>
            Open on Stake
          </button>
          {ai.hasKey !== false && (
            <button type="button" className="sports-secondary-btn" disabled={ai.running} onClick={read}>
              {ai.running ? 'Reading…' : ai.data ? 'Read again' : 'Read with AI'}
            </button>
          )}
        </div>
      </div>
      {showText && (
        <pre className="ai-promo-text">
          {promo.overviewText}
          {promo.termsText ? `\n\nTerms\n${promo.termsText}` : ''}
        </pre>
      )}
      <AiError error={ai.error} />
      {ai.data && (
        <div className="ai-panel">
          <p className="ai-summary">{ai.data.summary}</p>
          {ai.data.requirements.length > 0 && (
            <div className="ai-section">
              <h4>Conditions</h4>
              <ul className="ai-list">
                {ai.data.requirements.map((r, i) => (
                  <li key={i}>
                    <strong>{r.label}:</strong> {r.value}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className={ai.data.autoBetFit === 'manual-only' ? 'ai-text-warn' : 'ai-muted'}>
            <strong>{FIT_LABEL[ai.data.autoBetFit] || ai.data.autoBetFit}.</strong> {ai.data.autoBetFitReason}
          </p>
          {ai.data.changes.length > 0 && (
            <AiChangesPreview changes={ai.data.changes} sportSlugs={sports.map((s) => s.slug)} profileName={ai.data.profileName || promo.title} />
          )}
          {ai.data.manualSteps.length > 0 && (
            <div className="ai-section">
              <h4>By hand</h4>
              <ul className="ai-list">{ai.data.manualSteps.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          )}
          {ai.data.warnings.length > 0 && (
            <div className="ai-section">
              <h4>Voids the promotion</h4>
              <ul className="ai-list">{ai.data.warnings.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          )}
          {ai.data.unclear.length > 0 && (
            <div className="ai-section">
              <h4>Unclear in the text</h4>
              <ul className="ai-list">{ai.data.unclear.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          )}
          {ai.cachedAt != null && <p className="ai-meta">Saved answer from {new Date(ai.cachedAt).toLocaleString()} (no new cost).</p>}
          <AiMeta costUsd={ai.costUsd} model={ai.model} />
        </div>
      )}
      {!ai.data && ai.costUsd != null && <AiMeta costUsd={ai.costUsd} model={null} />}
    </div>
  );
}

/** K3 — Stake's current sports promotions; the AI reads the terms and proposes AutoBet settings that qualify. */
export function SportsPromotionsPanel({ sports }: { sports: Array<{ name: string; slug: string }> }) {
  const [open, setOpen] = useState(false);
  const [promos, setPromos] = useState<SportsPromotion[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyCheck = useAiRun<PromoAnswer>('promo-reader');

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      setPromos(await fetchSportsPromotions(force));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const toggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const isOpen = e.currentTarget.open;
    setOpen(isOpen);
    if (isOpen && !promos && !loading) void load();
  };

  return (
    <details className="copy-feed-block copy-feed-advanced" open={open} onToggle={toggle}>
      <summary className="copy-feed-kicker">
        <span className="ai-badge">AI</span>Sports promotions{promos ? ` (${promos.length})` : ''}
      </summary>
      <p className="sports-section-hint">
        Current Stake sports promotions. "Read with AI" explains the conditions and proposes AutoBet settings that qualify; you review every change.
      </p>
      {keyCheck.hasKey === false && <AiKeyHint />}
      <div className="ai-actions">
        <button type="button" className="ai-link" disabled={loading} onClick={() => void load(true)}>
          {loading ? 'Loading…' : 'Reload'}
        </button>
      </div>
      <AiError error={error} />
      {promos && promos.length === 0 && <p className="ai-muted">No sports promotions right now.</p>}
      {promos?.map((p) => <PromoCard key={p.slug} promo={p} sports={sports} />)}
    </details>
  );
}
