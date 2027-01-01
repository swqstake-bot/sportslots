import { useCallback, useEffect, useState } from 'react';
import { getT } from '../../i18n/useT';
import { aiClient, aiErrorText, type AiFeatureId } from '../../services/aiClient';
import { useAiStore } from '../../store/aiStore';
import { getCachedAiResult, setCachedAiResult } from '../../utils/aiResultCache';

export interface AiRunState<T> {
  data: T | null;
  error: string | null;
  running: boolean;
  costUsd: number | null;
  model: string | null;
  hasKey: boolean | null;
  /** Set when data came from the local cache instead of a new AI call. */
  cachedAt: number | null;
  run: (input: unknown) => Promise<void>;
  reset: () => void;
}

export interface AiRunCache {
  scope: string;
  key: string;
  maxAgeMs: number;
}

function readCache<T>(cache?: AiRunCache) {
  return cache ? getCachedAiResult<T>(cache.scope, cache.key, cache.maxAgeMs) : null;
}

/** Runs one AI feature and keeps its result, error and cost. With cache, a stored answer is shown first and new answers are stored. */
export function useAiRun<T>(feature: AiFeatureId, cache?: AiRunCache): AiRunState<T> {
  const status = useAiStore((s) => s.status);
  const refresh = useAiStore((s) => s.refresh);
  const [initial] = useState(() => readCache<T>(cache));
  const [data, setData] = useState<T | null>(initial?.data ?? null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [costUsd, setCostUsd] = useState<number | null>(initial?.costUsd ?? null);
  const [model, setModel] = useState<string | null>(initial?.model ?? null);
  const [cachedAt, setCachedAt] = useState<number | null>(initial?.at ?? null);
  const cacheScope = cache?.scope;
  const cacheKey = cache?.key;
  const cacheMaxAge = cache?.maxAgeMs;

  useEffect(() => {
    if (!status) void refresh();
  }, [status, refresh]);

  // A different cache key (other bet or changed promotion text) shows that key's stored answer, or nothing.
  const [shownKey, setShownKey] = useState(cacheKey);
  if (shownKey !== cacheKey) {
    setShownKey(cacheKey);
    const hit = cacheScope && cacheKey && cacheMaxAge ? getCachedAiResult<T>(cacheScope, cacheKey, cacheMaxAge) : null;
    setData(hit?.data ?? null);
    setCostUsd(hit?.costUsd ?? null);
    setModel(hit?.model ?? null);
    setCachedAt(hit?.at ?? null);
    setError(null);
  }

  const run = useCallback(
    async (input: unknown) => {
      setRunning(true);
      setError(null);
      setData(null);
      setCachedAt(null);
      const res = await aiClient.run<T>(feature, input);
      setRunning(false);
      setCostUsd(typeof res.costUsd === 'number' ? res.costUsd : null);
      if (res.ok) {
        setData(res.data);
        setModel(res.model);
        if (cacheScope && cacheKey) {
          setCachedAiResult<T>(cacheScope, cacheKey, { data: res.data, costUsd: res.costUsd, model: res.model });
        }
      } else {
        setError(aiErrorText(getT(), res.code, res.error));
      }
      void refresh();
    },
    [feature, refresh, cacheScope, cacheKey]
  );

  const reset = useCallback(() => {
    setData(null);
    setError(null);
    setCostUsd(null);
    setCachedAt(null);
  }, []);

  return { data, error, running, costUsd, model, hasKey: status ? status.hasKey : null, cachedAt, run, reset };
}
