import { formatUsd } from '../../services/aiClient';
import { useUiStore } from '../../store/uiStore';
import './ai.css';

export function AiKeyHint() {
  return (
    <p className="ai-muted">
      Add your Anthropic API key under{' '}
      <button type="button" className="ai-link" onClick={() => useUiStore.getState().setCurrentView('settings')}>
        Settings → AI
      </button>{' '}
      to use this.
    </p>
  );
}

export function AiMeta({ costUsd, model }: { costUsd: number | null; model: string | null }) {
  if (costUsd == null && !model) return null;
  return (
    <p className="ai-meta">
      AI analysis{model ? ` · ${model}` : ''}{costUsd != null ? ` · cost ${formatUsd(costUsd)}` : ''} · can be wrong, check before you act. No bet is placed by the AI.
    </p>
  );
}

export function AiError({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="ai-text-warn">{error}</p>;
}
