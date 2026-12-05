/**
 * Renderer side of the AI features. All calls go through the main process (electron/aiService.ts),
 * which holds the API key; this file only forwards data and results.
 */

export type AiFeatureId = 'autobet-diagnose' | 'autobet-profile' | 'results-analyst' | 'promo-reader' | 'slip-news-check';
export type AiModel = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';

export const AI_MODEL_LABELS: Record<AiModel, string> = {
  'claude-opus-5-5': 'Claude Opus 5.5 · best · ~$0.05–0.25 per run',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5 · half the price',
  'claude-haiku-5-5': 'Claude Haiku 5.5 · very cheap, weaker',
};

export interface AiStatus {
  hasKey: boolean;
  keyHint: string;
  encryptionAvailable: boolean;
  model: AiModel;
  models: AiModel[];
  monthlyCapUsd: number;
  language: 'de' | 'en';
  usage: { month: string; costUsd: number; calls: number };
  recent: Array<{ at: number; feature: AiFeatureId; model: string; costUsd: number; ok: boolean }>;
}

export interface AiRunOk<T> {
  ok: true;
  data: T;
  costUsd: number;
  model: string;
}

export interface AiRunError {
  ok: false;
  code: string;
  error: string;
  costUsd?: number;
}

export type AiRunResult<T> = AiRunOk<T> | AiRunError;

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const api = (window as unknown as { electronAPI?: { invoke?: (c: string, ...a: unknown[]) => Promise<unknown> } }).electronAPI;
  if (!api?.invoke) return Promise.reject(new Error('AI is only available in the desktop app.'));
  return api.invoke(channel, ...args) as Promise<T>;
}

export const aiClient = {
  status: () => invoke<AiStatus>('ai-status'),
  setKey: (key: string) => invoke<{ ok: boolean; error?: string }>('ai-set-key', key),
  clearKey: () => invoke<{ ok: boolean }>('ai-clear-key'),
  testKey: () => invoke<{ ok: boolean; error?: string }>('ai-test-key'),
  setConfig: (patch: Partial<Pick<AiStatus, 'model' | 'monthlyCapUsd' | 'language'>>) => invoke<{ ok: boolean }>('ai-set-config', patch),
  async run<T>(feature: AiFeatureId, input: unknown): Promise<AiRunResult<T>> {
    try {
      return await invoke<AiRunResult<T>>('ai-run', { feature, input });
    } catch (err) {
      return { ok: false, code: 'ipc', error: err instanceof Error ? err.message : String(err) };
    }
  },
};

export function formatUsd(value: number | undefined): string {
  const n = Number(value) || 0;
  return n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`;
}
