/**
 * Small localStorage cache for AI answers, so reopening a promotion or a bet slip does not pay for the same answer again.
 * Entries are keyed by scope + key and expire after the age the caller allows.
 */

export interface CachedAiResult<T> {
  data: T;
  at: number;
  costUsd: number | null;
  model: string | null;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'swqbot-ai-cache-v1';
const MAX_ENTRIES = 80;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readAll(storage: StorageLike | null): Record<string, CachedAiResult<unknown>> {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function getCachedAiResult<T>(
  scope: string,
  key: string,
  maxAgeMs: number,
  now = Date.now(),
  storage: StorageLike | null = defaultStorage()
): CachedAiResult<T> | null {
  const entry = readAll(storage)[`${scope}:${key}`];
  if (!entry || typeof entry.at !== 'number' || now - entry.at > maxAgeMs) return null;
  return entry as CachedAiResult<T>;
}

export function setCachedAiResult<T>(
  scope: string,
  key: string,
  value: Omit<CachedAiResult<T>, 'at'>,
  now = Date.now(),
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  const all = readAll(storage);
  all[`${scope}:${key}`] = { ...value, at: now };
  const kept = Object.entries(all)
    .sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0))
    .slice(0, MAX_ENTRIES);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* storage full: skip caching */
  }
}

/** Short stable hash of a text (FNV-1a), e.g. to notice that a promotion text changed. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}
