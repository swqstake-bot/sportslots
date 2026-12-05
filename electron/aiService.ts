/**
 * AI service (main process only). Holds the user's Anthropic API key encrypted with Electron safeStorage,
 * runs the features from aiFeatures.ts and tracks cost against a monthly cap.
 * The renderer never sees the key: it only gets hasKey and the last four characters.
 */
import { app, ipcMain, safeStorage } from 'electron';
import Anthropic from '@anthropic-ai/sdk';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  BetaContentBlockParam,
  BetaMessageParam,
  BetaTool,
  BetaToolUnion,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { FEATURES, SHARED_RULES, isAiFeatureId, type AiFeature, type AiFeatureId } from './aiFeatures.js';

export const AI_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type AiModel = (typeof AI_MODELS)[number];
export type AiLanguage = 'de' | 'en';

interface AiCallRecord {
  at: number;
  feature: AiFeatureId;
  model: string;
  costUsd: number;
  ok: boolean;
}

interface AiConfig {
  model: AiModel;
  /** Stop AI calls once this month's cost reaches this (USD); 0 = no cap. */
  monthlyCapUsd: number;
  language: AiLanguage;
  usage: { month: string; costUsd: number; calls: number };
  recent: AiCallRecord[];
}

const DEFAULT_CONFIG: AiConfig = {
  model: 'claude-opus-5-5',
  monthlyCapUsd: 10,
  language: 'de',
  usage: { month: '', costUsd: 0, calls: 0 },
  recent: [],
};

/** USD per million tokens. First matching prefix wins; unknown models are priced like Opus 5 (conservative). */
const PRICES: Array<[string, { input: number; output: number; cacheWrite: number; cacheRead: number }]> = [
  ['claude-opus-5-5', { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 }],
  ['claude-haiku-5-5', { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 }],
  ['claude-sonnet', { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 }],
  ['claude-haiku', { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 }],
];
const UNKNOWN_PRICE = { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 };
const WEB_SEARCH_USD = 0.01;
/** Models that accept server-side `fallbacks: "default"` (Haiku 5.5 rejects it). */
const FALLBACK_MODELS = new Set<string>(['claude-opus-5-5', 'claude-sonnet-5-5']);

interface TokenUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

function priceFor(model: string) {
  return PRICES.find(([prefix]) => model.startsWith(prefix))?.[1] ?? UNKNOWN_PRICE;
}

function tokensCost(model: string, u: TokenUsage): number {
  const p = priceFor(model);
  return (
    ((u.input_tokens || 0) * p.input +
      (u.output_tokens || 0) * p.output +
      (u.cache_creation_input_tokens || 0) * p.cacheWrite +
      (u.cache_read_input_tokens || 0) * p.cacheRead) /
    1_000_000
  );
}

/** Cost of one response. With a server-side fallback, each iteration is priced at the model that ran it. */
export function responseCostUsd(
  requestedModel: string,
  usage: TokenUsage & {
    iterations?: Array<TokenUsage & { type?: string; model?: string | null }> | null;
    server_tool_use?: { web_search_requests?: number | null } | null;
  }
): number {
  const iterations = (usage.iterations || []).filter((it) => it.type === 'message' || it.type === 'fallback_message');
  const tokens = iterations.length
    ? iterations.reduce((sum, it) => sum + tokensCost(it.model || requestedModel, it), 0)
    : tokensCost(requestedModel, usage);
  return tokens + (usage.server_tool_use?.web_search_requests || 0) * WEB_SEARCH_USD;
}

function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const keyPath = () => path.join(app.getPath('userData'), 'ai-key.bin');
const configPath = () => path.join(app.getPath('userData'), 'ai-config.json');

async function loadConfig(): Promise<AiConfig> {
  let saved: Partial<AiConfig> = {};
  try {
    saved = JSON.parse(await fs.readFile(configPath(), 'utf8')) as Partial<AiConfig>;
  } catch {
    /* first run */
  }
  const cfg: AiConfig = { ...DEFAULT_CONFIG, ...saved, usage: { ...DEFAULT_CONFIG.usage, ...(saved.usage || {}) } };
  if (!AI_MODELS.includes(cfg.model)) cfg.model = DEFAULT_CONFIG.model;
  if (cfg.language !== 'en') cfg.language = 'de';
  if (!Number.isFinite(cfg.monthlyCapUsd) || cfg.monthlyCapUsd < 0) cfg.monthlyCapUsd = DEFAULT_CONFIG.monthlyCapUsd;
  if (!Array.isArray(cfg.recent)) cfg.recent = [];
  if (cfg.usage.month !== monthKey()) cfg.usage = { month: monthKey(), costUsd: 0, calls: 0 };
  return cfg;
}

async function saveConfig(cfg: AiConfig): Promise<void> {
  await fs.writeFile(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

async function readKey(): Promise<string | null> {
  try {
    const buf = await fs.readFile(keyPath());
    if (!safeStorage.isEncryptionAvailable()) return null;
    const key = safeStorage.decryptString(buf).trim();
    return key || null;
  } catch {
    return null;
  }
}

function errorResult(err: unknown): { ok: false; code: string; error: string } {
  if (err instanceof Anthropic.AuthenticationError) return { ok: false, code: 'auth', error: 'The API key was rejected. Check it in Settings → AI.' };
  if (err instanceof Anthropic.PermissionDeniedError) return { ok: false, code: 'permission', error: `No permission for this request: ${err.message}` };
  if (err instanceof Anthropic.PaymentRequiredError) return { ok: false, code: 'billing', error: 'No API credit left. Add credit in the Claude Console (Billing).' };
  if (err instanceof Anthropic.RateLimitError) return { ok: false, code: 'rate', error: 'Too many requests right now. Try again in a minute.' };
  if (err instanceof Anthropic.APIConnectionError) return { ok: false, code: 'network', error: 'Could not reach the Anthropic API. Check the internet connection.' };
  if (err instanceof Anthropic.APIError) return { ok: false, code: 'api', error: `API error ${err.status ?? ''}: ${err.message}`.trim() };
  return { ok: false, code: 'error', error: err instanceof Error ? err.message : String(err) };
}

async function status() {
  const cfg = await loadConfig();
  const key = await readKey();
  return {
    hasKey: Boolean(key),
    keyHint: key ? `…${key.slice(-4)}` : '',
    encryptionAvailable: safeStorage.isEncryptionAvailable(),
    model: cfg.model,
    models: [...AI_MODELS],
    monthlyCapUsd: cfg.monthlyCapUsd,
    language: cfg.language,
    usage: cfg.usage,
    recent: cfg.recent.slice(0, 20),
  };
}

async function setKey(raw: unknown) {
  const key = String(raw ?? '').trim();
  if (key.length < 20 || /\s/.test(key)) return { ok: false, code: 'format', error: 'That does not look like an API key.' };
  if (!safeStorage.isEncryptionAvailable()) {
    return { ok: false, code: 'encryption', error: 'Secure storage is not available on this system, so the key is not saved.' };
  }
  try {
    // Free call that only checks the key.
    await new Anthropic({ apiKey: key, maxRetries: 1, timeout: 20_000 }).models.list({ limit: 1 });
  } catch (err) {
    return errorResult(err);
  }
  await fs.writeFile(keyPath(), safeStorage.encryptString(key));
  return { ok: true };
}

async function clearKey() {
  await fs.rm(keyPath(), { force: true });
  return { ok: true };
}

async function testKey() {
  const key = await readKey();
  if (!key) return { ok: false, code: 'no-key', error: 'No API key saved.' };
  try {
    await new Anthropic({ apiKey: key, maxRetries: 1, timeout: 20_000 }).models.list({ limit: 1 });
    return { ok: true };
  } catch (err) {
    return errorResult(err);
  }
}

async function setConfig(patch: unknown) {
  const cfg = await loadConfig();
  const p = (patch && typeof patch === 'object' ? patch : {}) as Partial<AiConfig>;
  if (typeof p.model === 'string' && (AI_MODELS as readonly string[]).includes(p.model)) cfg.model = p.model as AiModel;
  if (p.language === 'de' || p.language === 'en') cfg.language = p.language;
  if (typeof p.monthlyCapUsd === 'number' && Number.isFinite(p.monthlyCapUsd) && p.monthlyCapUsd >= 0) {
    cfg.monthlyCapUsd = Math.min(10_000, p.monthlyCapUsd);
  }
  await saveConfig(cfg);
  return { ok: true };
}

async function record(cfg: AiConfig, entry: AiCallRecord) {
  cfg.usage = { month: cfg.usage.month, costUsd: cfg.usage.costUsd + entry.costUsd, calls: cfg.usage.calls + 1 };
  cfg.recent = [entry, ...cfg.recent].slice(0, 50);
  await saveConfig(cfg);
}

let running = 0;

const SUBMIT_TOOL = 'submit_result';
/** Upper bound of requests in one web-search run (pause_turn resumes plus one reminder to submit). */
const MAX_TOOL_ROUNDS = 5;

type RunOk = { ok: true; data: unknown; costUsd: number; model: string; usage: { input: number; output: number } };
type RunFail = { ok: false; code: string; error: string; costUsd?: number; model?: string };

interface RunContext {
  client: Anthropic;
  cfg: AiConfig;
  feature: AiFeatureId;
  def: AiFeature;
  system: string;
  input: unknown;
  inputJson: string;
}

/** Structured output (output_config.format): one request, the answer is JSON text. */
async function runJsonFeature(ctx: RunContext): Promise<RunOk | RunFail> {
  const { client, cfg, feature, def } = ctx;
  const useFallback = FALLBACK_MODELS.has(cfg.model);
  const stream = client.beta.messages.stream({
    model: cfg.model,
    max_tokens: def.maxTokens,
    system: ctx.system,
    output_config: { effort: def.effort, format: { type: 'json_schema', schema: def.schema } },
    messages: [{ role: 'user', content: `Data (JSON):\n${ctx.inputJson}` }],
    ...(useFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
  });
  const msg = await stream.finalMessage();
  const costUsd = responseCostUsd(cfg.model, msg.usage);
  const servedBy = msg.model || cfg.model;
  const base = { costUsd, model: servedBy, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens } };

  if (msg.stop_reason === 'refusal') {
    await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: false });
    return { ok: false, code: 'refusal', error: 'The model declined this request.', ...base };
  }
  if (msg.stop_reason === 'max_tokens') {
    await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: false });
    return { ok: false, code: 'truncated', error: 'The answer was cut off. Narrow the data and try again.', ...base };
  }
  const text = msg.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('')
    .trim();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: false });
    return { ok: false, code: 'bad-output', error: 'The answer could not be read. Try again.', ...base };
  }
  await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: true });
  return { ok: true, data, ...base };
}

/**
 * Web search run: the model searches (server tool) and hands its answer to a strict client tool.
 * Handles pause_turn (resend the paused turn unchanged, keep the container) and one reminder if it stops without submitting.
 * No server-side fallback here, to keep the multi-request turn simple.
 */
async function runWebSearchFeature(ctx: RunContext): Promise<RunOk | RunFail> {
  const { client, cfg, feature, def } = ctx;
  const web = def.webSearch!;
  const tools: BetaToolUnion[] = [
    {
      type: 'web_search_20260318',
      name: 'web_search',
      max_uses: web.maxSearches(ctx.input),
      response_inclusion: 'excluded',
    },
    {
      name: SUBMIT_TOOL,
      description: web.submitDescription,
      input_schema: def.schema as BetaTool.InputSchema,
      strict: true,
    },
  ];
  const messages: BetaMessageParam[] = [{ role: 'user', content: `Data (JSON):\n${ctx.inputJson}` }];
  let container: string | undefined;
  let costUsd = 0;
  let servedBy: string = cfg.model;
  let inputTokens = 0;
  let outputTokens = 0;
  let reminded = false;

  const fail = async (code: string, error: string): Promise<RunFail> => {
    await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: false });
    return { ok: false, code, error, costUsd, model: servedBy };
  };

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const msg = await client.beta.messages
        .stream({
          model: cfg.model,
          max_tokens: def.maxTokens,
          system: ctx.system,
          output_config: { effort: def.effort },
          tools,
          tool_choice: { type: 'auto' },
          messages,
          ...(container ? { container } : {}),
        })
        .finalMessage();
      costUsd += responseCostUsd(cfg.model, msg.usage);
      servedBy = msg.model || servedBy;
      inputTokens += msg.usage.input_tokens || 0;
      outputTokens += msg.usage.output_tokens || 0;
      if (msg.container?.id) container = msg.container.id;

      if (msg.stop_reason === 'refusal') return await fail('refusal', 'The model declined this request.');
      if (msg.stop_reason === 'max_tokens') return await fail('truncated', 'The answer was cut off. Check fewer legs and try again.');

      const submit = msg.content.find((block) => block.type === 'tool_use' && block.name === SUBMIT_TOOL);
      if (submit && submit.type === 'tool_use' && submit.input && typeof submit.input === 'object') {
        await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: true });
        return { ok: true, data: submit.input, costUsd, model: servedBy, usage: { input: inputTokens, output: outputTokens } };
      }
      if (msg.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: msg.content as BetaContentBlockParam[] });
        continue;
      }
      if (reminded) break;
      reminded = true;
      messages.push({ role: 'assistant', content: msg.content as BetaContentBlockParam[] });
      messages.push({ role: 'user', content: `Call ${SUBMIT_TOOL} now with your result.` });
    }
    return await fail('bad-output', 'The AI did not return a result. Try again.');
  } catch (err) {
    // Requests before the error may already have cost money: count them.
    if (costUsd > 0) await record(cfg, { at: Date.now(), feature, model: servedBy, costUsd, ok: false });
    return { ...errorResult(err), ...(costUsd > 0 ? { costUsd } : {}) };
  }
}

async function runFeature(payload: unknown) {
  const { feature, input } = (payload && typeof payload === 'object' ? payload : {}) as { feature?: unknown; input?: unknown };
  if (!isAiFeatureId(feature)) return { ok: false, code: 'feature', error: 'Unknown AI feature.' };
  const def = FEATURES[feature];
  const cfg = await loadConfig();
  if (cfg.monthlyCapUsd > 0 && cfg.usage.costUsd >= cfg.monthlyCapUsd) {
    return {
      ok: false,
      code: 'cap',
      error: `Monthly AI limit reached (${cfg.usage.costUsd.toFixed(2)} of ${cfg.monthlyCapUsd.toFixed(2)} USD). Raise it in Settings → AI.`,
    };
  }
  const key = await readKey();
  if (!key) return { ok: false, code: 'no-key', error: 'Add your Anthropic API key in Settings → AI first.' };
  const inputJson = JSON.stringify(input ?? {});
  if (inputJson.length > def.maxInputChars) {
    return { ok: false, code: 'too-large', error: 'Too much data for one AI request. Narrow the filter and try again.' };
  }
  if (running >= 2) return { ok: false, code: 'busy', error: 'Two AI requests are already running. Wait for one to finish.' };

  const language = cfg.language === 'en' ? 'English' : 'German';
  const ctx: RunContext = {
    client: new Anthropic({ apiKey: key, maxRetries: 2, timeout: def.webSearch ? 300_000 : 180_000 }),
    cfg,
    feature,
    def,
    system: `${SHARED_RULES}\n\n${def.task}\n\nToday is ${new Date().toISOString().slice(0, 10)}. Write all text for the user in ${language}. Keep field keys and option values exactly as given.`,
    input,
    inputJson,
  };
  running += 1;
  try {
    return def.webSearch ? await runWebSearchFeature(ctx) : await runJsonFeature(ctx);
  } catch (err) {
    return errorResult(err);
  } finally {
    running -= 1;
  }
}

export function registerAiIpc(): void {
  ipcMain.handle('ai-status', () => status());
  ipcMain.handle('ai-set-key', (_event, key: unknown) => setKey(key));
  ipcMain.handle('ai-clear-key', () => clearKey());
  ipcMain.handle('ai-test-key', () => testKey());
  ipcMain.handle('ai-set-config', (_event, patch: unknown) => setConfig(patch));
  ipcMain.handle('ai-run', (_event, payload: unknown) => runFeature(payload));
}
