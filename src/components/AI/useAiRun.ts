import { useCallback, useEffect, useState } from 'react';
import { aiClient, type AiFeatureId } from '../../services/aiClient';
import { useAiStore } from '../../store/aiStore';

export interface AiRunState<T> {
  data: T | null;
  error: string | null;
  running: boolean;
  costUsd: number | null;
  model: string | null;
  hasKey: boolean | null;
  run: (input: unknown) => Promise<void>;
  reset: () => void;
}

/** Runs one AI feature and keeps its result, error and cost. */
export function useAiRun<T>(feature: AiFeatureId): AiRunState<T> {
  const status = useAiStore((s) => s.status);
  const refresh = useAiStore((s) => s.refresh);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [costUsd, setCostUsd] = useState<number | null>(null);
  const [model, setModel] = useState<string | null>(null);

  useEffect(() => {
    if (!status) void refresh();
  }, [status, refresh]);

  const run = useCallback(
    async (input: unknown) => {
      setRunning(true);
      setError(null);
      setData(null);
      const res = await aiClient.run<T>(feature, input);
      setRunning(false);
      setCostUsd(typeof res.costUsd === 'number' ? res.costUsd : null);
      if (res.ok) {
        setData(res.data);
        setModel(res.model);
      } else {
        setError(res.error);
      }
      void refresh();
    },
    [feature, refresh]
  );

  const reset = useCallback(() => {
    setData(null);
    setError(null);
    setCostUsd(null);
  }, []);

  return { data, error, running, costUsd, model, hasKey: status ? status.hasKey : null, run, reset };
}
