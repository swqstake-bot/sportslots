/**
 * Renderer side of the AI features. All calls go through the main process (electron/aiService.ts),
 * which holds the API key; this file only forwards data and results.
 */

import { getT, type Translate } from '../i18n/useT';
import { formatUsd } from '../components/Pult/pultFormat';

export type AiFeatureId = 'autobet-diagnose' | 'autobet-profile' | 'results-analyst' | 'promo-reader' | 'slip-news-check';
export type AiModel = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';

export const modelText = (t: Translate, model: AiModel): string => ({
  'claude-opus-5-5': t('Claude Opus 5.5, am besten, etwa 0,05 bis 0,25 $ je Anfrage', 'Claude Opus 5.5, best, about $0.05 to $0.25 per request'),
  'claude-sonnet-5-5': t('Claude Sonnet 5.5, halber Preis', 'Claude Sonnet 5.5, half the price'),
  'claude-haiku-5-5': t('Claude Haiku 5.5, sehr günstig, aber schwächer', 'Claude Haiku 5.5, very cheap but weaker'),
})[model] ?? model;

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
  if (!api?.invoke) return Promise.reject(new Error(getT()('Die KI-Helfer gibt es nur in der App.', 'The AI helpers only exist in the app.')));
  return api.invoke(channel, ...args) as Promise<T>;
}

export const aiClient = {
  status: () => invoke<AiStatus>('ai-status'),
  setKey: (key: string) => invoke<{ ok: boolean; code?: string; error?: string }>('ai-set-key', key),
  clearKey: () => invoke<{ ok: boolean }>('ai-clear-key'),
  testKey: () => invoke<{ ok: boolean; code?: string; error?: string }>('ai-test-key'),
  setConfig: (patch: Partial<Pick<AiStatus, 'model' | 'monthlyCapUsd' | 'language'>>) => invoke<{ ok: boolean }>('ai-set-config', patch),
  async run<T>(feature: AiFeatureId, input: unknown): Promise<AiRunResult<T>> {
    try {
      return await invoke<AiRunResult<T>>('ai-run', { feature, input });
    } catch (err) {
      return { ok: false, code: 'ipc', error: err instanceof Error ? err.message : String(err) };
    }
  },
};

/** Kosten einer Anfrage; sehr kleine werden nicht zu 0. */
export function formatCost(value: number | undefined): string {
  const n = Number(value) || 0;
  return n < 0.01 && n > 0 ? `<${formatUsd(0.01)}` : formatUsd(n);
}

/** Der Hauptprozess meldet Fehler auf Englisch, die häufigen gibt es auch auf Deutsch. */
export function aiErrorText(t: Translate, code: string, error: string): string {
  const texts: Record<string, string> = {
    auth: 'Anthropic lehnt den Schlüssel ab. Prüf ihn in den Einstellungen unter „KI“.',
    billing: 'Das Guthaben bei Anthropic ist leer.',
    rate: 'Gerade zu viele Anfragen. Versuch es in einer Minute noch einmal.',
    network: 'Anthropic ist nicht erreichbar. Prüf die Internetverbindung.',
    refusal: 'Die KI hat die Anfrage abgelehnt.',
    truncated: 'Die Antwort war zu lang und wurde abgeschnitten. Grenz die Ansicht ein.',
    'bad-output': 'Die Antwort war nicht lesbar. Versuch es noch einmal.',
    'no-key': 'Es ist kein Schlüssel gespeichert.',
    format: 'Das sieht nicht nach einem Anthropic-Schlüssel aus.',
    'too-large': 'Das sind zu viele Daten für eine Anfrage. Grenz die Ansicht ein.',
    busy: 'Es laufen schon zwei KI-Anfragen. Warte, bis eine fertig ist.',
    cap: 'Das Monatslimit für die KI ist erreicht. Du kannst es in den Einstellungen unter „KI“ erhöhen.',
  };
  return t(texts[code] ?? error, error);
}
