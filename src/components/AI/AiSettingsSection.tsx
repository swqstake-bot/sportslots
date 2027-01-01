import { useEffect, useState } from 'react';
import { aiClient, aiErrorText, formatCost, modelText, type AiModel } from '../../services/aiClient';
import { formatWhen } from '../Pult/pultFormat';
import { useAiStore } from '../../store/aiStore';
import { useT } from '../../i18n/useT';

/** Settings → AI: API key (stored encrypted in the main process), model, language and monthly limit. */
export function AiSettingsSection() {
  const t = useT();
  const features: Record<string, string> = {
    'autobet-diagnose': t('Warum findet AutoBet nichts?', 'Why does AutoBet find nothing?'),
    'autobet-profile': t('Einstellungen aus einem Satz', 'Settings from one sentence'),
    'results-analyst': t('Ergebnisse auswerten', 'Results analysis'),
    'promo-reader': t('Aktion lesen', 'Promotion reader'),
    'slip-news-check': t('Nachrichten zu den Spielen', 'News about the events'),
  };
  const status = useAiStore((s) => s.status);
  const refresh = useAiStore((s) => s.refresh);
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [capInput, setCapInput] = useState('');

  useEffect(() => {
    void refresh().then((s) => {
      if (s) setCapInput(String(s.monthlyCapUsd));
    });
  }, [refresh]);

  const saveKey = async () => {
    setBusy(true);
    setMessage(null);
    const res = await aiClient.setKey(keyInput).catch((e: Error) => ({ ok: false, code: '', error: e.message }));
    setBusy(false);
    if (res.ok) {
      setKeyInput('');
      setMessage({ ok: true, text: t('Schlüssel geprüft und verschlüsselt gespeichert.', 'Key checked and saved (encrypted).') });
    } else {
      setMessage({ ok: false, text: res.error ? aiErrorText(t, res.code ?? '', res.error) : t('Der Schlüssel ließ sich nicht speichern.', 'The key could not be saved.') });
    }
    void refresh();
  };

  const testKey = async () => {
    setBusy(true);
    const res = await aiClient.testKey().catch((e: Error) => ({ ok: false, code: '', error: e.message }));
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: t('Der Schlüssel funktioniert.', 'The key works.') } : { ok: false, text: res.error ? aiErrorText(t, res.code ?? '', res.error) : t('Der Schlüssel funktioniert nicht.', 'The key does not work.') });
  };

  const removeKey = async () => {
    if (!window.confirm(t('Gespeicherten API-Schlüssel entfernen?', 'Remove the saved API key?'))) return;
    await aiClient.clearKey();
    setMessage({ ok: true, text: t('Schlüssel entfernt.', 'Key removed.') });
    void refresh();
  };

  const setModel = async (model: AiModel) => {
    await aiClient.setConfig({ model });
    void refresh();
  };

  const setLanguage = async (language: 'de' | 'en') => {
    await aiClient.setConfig({ language });
    void refresh();
  };

  const saveCap = async () => {
    const n = parseFloat(capInput.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) {
      setCapInput(String(status?.monthlyCapUsd ?? 10));
      return;
    }
    await aiClient.setConfig({ monthlyCapUsd: n });
    void refresh();
  };

  const usage = status?.usage;
  const cap = status?.monthlyCapUsd ?? 0;

  return (
    <section className="workspace-settings-section" aria-labelledby="settings-ai">
      <div className="workspace-settings-description">
        <h3 id="settings-ai">{t('KI', 'AI')}</h3>
        <p>
          {t(
            'KI-Helfer im Sport: leere Suchläufe erklären, ein Profil aus einem Satz bauen, Ergebnisse auswerten. Sie nutzen deinen eigenen Anthropic-Schlüssel und laufen nur auf Knopfdruck. Die KI setzt nie Wetten, Änderungen gelten erst nach deinem Klick.',
            'Optional AI helpers in Sports (explain empty scans, build a profile from a sentence, analyse results). They use your own Anthropic API key and only run when you press their button. The AI never places bets; changes are only applied after you click Apply.'
          )}
        </p>
      </div>
      <div className="workspace-settings-controls">
        <div className="workspace-setting-row">
          <div>
            <strong>{t('Anthropic-API-Schlüssel', 'Anthropic API key')}</strong>
            <p>
              {status?.hasKey
                ? t(`Gespeichert (${status.keyHint}), verschlüsselt auf diesem PC. Er geht nur an die Anthropic-API.`, `Saved (${status.keyHint}), encrypted on this PC. It never leaves the app's main process except to call the Anthropic API.`)
                : t('Erstell einen Schlüssel in der Claude Console (platform.claude.com, API Keys) und lade unter Billing Guthaben auf. Ein claude.ai-Abo zählt dafür nicht.', 'Create a key in the Claude Console (platform.claude.com → API Keys) and add credit under Billing. A claude.ai subscription is separate.')}
            </p>
            {status && !status.encryptionAvailable && <p className="ai-text-warn">{t('Auf diesem System gibt es keinen sicheren Speicher, der Schlüssel lässt sich nicht ablegen.', 'Secure storage is not available on this system, so a key cannot be saved.')}</p>}
          </div>
          <div className="workspace-button-row">
            <input
              type="password"
              className="ai-key-input"
              placeholder={status?.hasKey ? t('Schlüssel ersetzen…', 'Replace key…') : 'sk-ant-…'}
              value={keyInput}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <button type="button" className="workspace-button" disabled={busy || keyInput.trim().length < 20} onClick={() => void saveKey()}>
              {busy ? t('Wird geprüft…', 'Checking…') : t('Schlüssel speichern', 'Save key')}
            </button>
            {status?.hasKey && (
              <>
                <button type="button" className="workspace-button" disabled={busy} onClick={() => void testKey()}>{t('Testen', 'Test')}</button>
                <button type="button" className="workspace-button is-danger" disabled={busy} onClick={() => void removeKey()}>{t('Entfernen', 'Remove')}</button>
              </>
            )}
          </div>
        </div>
        {message && <p className={message.ok ? 'ai-text-ok' : 'ai-text-warn'}>{message.text}</p>}
        <label className="workspace-setting-row">
          <span>
            <strong>{t('Modell', 'Model')}</strong>
            <span className="workspace-setting-help">{t('Opus liefert die beste Auswertung. Sonnet kostet etwa die Hälfte. Haiku ist sehr günstig, aber merklich schwächer.', 'Opus gives the best analysis. Sonnet costs about half. Haiku is very cheap but noticeably weaker.')}</span>
          </span>
          <select value={status?.model ?? 'claude-opus-5-5'} onChange={(e) => void setModel(e.target.value as AiModel)}>
            {(status?.models ?? []).map((m) => (
              <option key={m} value={m}>{modelText(t, m)}</option>
            ))}
          </select>
        </label>
        <label className="workspace-setting-row">
          <span>
            <strong>{t('Sprache der Antworten', 'Answer language')}</strong>
            <span className="workspace-setting-help">{t('In dieser Sprache erklärt die KI.', 'Language of the AI explanations.')}</span>
          </span>
          <select value={status?.language ?? 'de'} onChange={(e) => void setLanguage(e.target.value === 'en' ? 'en' : 'de')}>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </select>
        </label>
        <div className="workspace-setting-row">
          <div>
            <strong>{t('Monatsgrenze in USD', 'Monthly limit · USD')}</strong>
            <p>
              {t('Ist die Grenze erreicht, macht die KI bis Monatsende Pause (0 heißt keine Grenze).', 'AI calls stop once this month’s cost reaches the limit (0 = no limit).')}{' '}
              {t('Diesen Monat', 'This month')}: {formatCost(usage?.costUsd)}{cap > 0 ? ` ${t('von', 'of')} ${formatCost(cap)}` : ''}, {usage?.calls ?? 0} {t('Aufrufe', 'calls')}.
            </p>
          </div>
          <div className="workspace-button-row">
            <input
              type="number"
              min={0}
              step={1}
              className="ai-cap-input"
              value={capInput}
              onChange={(e) => setCapInput(e.target.value)}
              onBlur={() => void saveCap()}
            />
          </div>
        </div>
        {status && status.recent.length > 0 && (
          <details className="ai-recent">
            <summary>{t('Letzte KI-Aufrufe', 'Recent AI calls')}</summary>
            <ul>
              {status.recent.slice(0, 10).map((r) => (
                <li key={`${r.at}-${r.feature}`}>
                  {formatWhen(r.at)}, {features[r.feature] ?? r.feature}, {r.model}, {formatCost(r.costUsd)}
                  {r.ok ? '' : t(', fehlgeschlagen', ' · failed')}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
