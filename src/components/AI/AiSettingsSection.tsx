import { useEffect, useState } from 'react';
import { aiClient, AI_MODEL_LABELS, formatUsd, type AiModel } from '../../services/aiClient';
import { useAiStore } from '../../store/aiStore';

const FEATURE_LABELS: Record<string, string> = {
  'autobet-diagnose': 'Why no bets?',
  'autobet-profile': 'Profile from a sentence',
  'results-analyst': 'Results analysis',
  'promo-reader': 'Promotion reader',
  'slip-news-check': 'News check (web search)',
};

/** Settings → AI: API key (stored encrypted in the main process), model, language and monthly limit. */
export function AiSettingsSection() {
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
    const res = await aiClient.setKey(keyInput).catch((e: Error) => ({ ok: false, error: e.message }));
    setBusy(false);
    if (res.ok) {
      setKeyInput('');
      setMessage({ ok: true, text: 'Key checked and saved (encrypted).' });
    } else {
      setMessage({ ok: false, text: res.error || 'The key could not be saved.' });
    }
    void refresh();
  };

  const testKey = async () => {
    setBusy(true);
    const res = await aiClient.testKey().catch((e: Error) => ({ ok: false, error: e.message }));
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: 'The key works.' } : { ok: false, text: res.error || 'The key does not work.' });
  };

  const removeKey = async () => {
    if (!window.confirm('Remove the saved API key?')) return;
    await aiClient.clearKey();
    setMessage({ ok: true, text: 'Key removed.' });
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
        <h3 id="settings-ai">AI</h3>
        <p>
          Optional AI helpers in Sports (explain empty scans, build a profile from a sentence, analyse results). They use your own Anthropic API key and only
          run when you press their button. The AI never places bets; changes are only applied after you click Apply.
        </p>
      </div>
      <div className="workspace-settings-controls">
        <div className="workspace-setting-row">
          <div>
            <strong>Anthropic API key</strong>
            <p>
              {status?.hasKey
                ? `Saved (${status.keyHint}), encrypted on this PC. It never leaves the app's main process except to call the Anthropic API.`
                : 'Create a key in the Claude Console (platform.claude.com → API Keys) and add credit under Billing. A claude.ai subscription is separate.'}
            </p>
            {status && !status.encryptionAvailable && <p className="ai-text-warn">Secure storage is not available on this system, so a key cannot be saved.</p>}
          </div>
          <div className="workspace-button-row">
            <input
              type="password"
              className="ai-key-input"
              placeholder={status?.hasKey ? 'Replace key…' : 'sk-ant-…'}
              value={keyInput}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <button type="button" className="workspace-button" disabled={busy || keyInput.trim().length < 20} onClick={() => void saveKey()}>
              {busy ? 'Checking…' : 'Save key'}
            </button>
            {status?.hasKey && (
              <>
                <button type="button" className="workspace-button" disabled={busy} onClick={() => void testKey()}>Test</button>
                <button type="button" className="workspace-button is-danger" disabled={busy} onClick={() => void removeKey()}>Remove</button>
              </>
            )}
          </div>
        </div>
        {message && <p className={message.ok ? 'ai-text-ok' : 'ai-text-warn'}>{message.text}</p>}
        <label className="workspace-setting-row">
          <span>
            <strong>Model</strong>
            <span className="workspace-setting-help">Opus gives the best analysis. Sonnet costs about half. Haiku is very cheap but noticeably weaker.</span>
          </span>
          <select value={status?.model ?? 'claude-opus-5-5'} onChange={(e) => void setModel(e.target.value as AiModel)}>
            {(status?.models ?? (Object.keys(AI_MODEL_LABELS) as AiModel[])).map((m) => (
              <option key={m} value={m}>{AI_MODEL_LABELS[m] ?? m}</option>
            ))}
          </select>
        </label>
        <label className="workspace-setting-row">
          <span>
            <strong>Answer language</strong>
            <span className="workspace-setting-help">Language of the AI's explanations.</span>
          </span>
          <select value={status?.language ?? 'de'} onChange={(e) => void setLanguage(e.target.value === 'en' ? 'en' : 'de')}>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </select>
        </label>
        <div className="workspace-setting-row">
          <div>
            <strong>Monthly limit · USD</strong>
            <p>
              AI calls stop once this month's cost reaches the limit (0 = no limit). This month: {formatUsd(usage?.costUsd)} in {usage?.calls ?? 0} call(s)
              {cap > 0 ? ` of ${formatUsd(cap)}` : ''}.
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
            <summary>Recent AI calls</summary>
            <ul>
              {status.recent.slice(0, 10).map((r) => (
                <li key={`${r.at}-${r.feature}`}>
                  {new Date(r.at).toLocaleString()} · {FEATURE_LABELS[r.feature] ?? r.feature} · {r.model} · {formatUsd(r.costUsd)}
                  {r.ok ? '' : ' · failed'}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
