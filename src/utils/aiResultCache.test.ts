import { describe, expect, it } from 'vitest';
import { getCachedAiResult, setCachedAiResult, textHash } from './aiResultCache';

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

describe('aiResultCache', () => {
  it('returns a fresh entry and drops an expired one', () => {
    const storage = memoryStorage();
    setCachedAiResult('promo', 'a', { data: { x: 1 }, costUsd: 0.05, model: 'm' }, 1000, storage);
    expect(getCachedAiResult('promo', 'a', 500, 1400, storage)?.data).toEqual({ x: 1 });
    expect(getCachedAiResult('promo', 'a', 500, 1600, storage)).toBeNull();
    expect(getCachedAiResult('news', 'a', 500, 1400, storage)).toBeNull();
  });

  it('keeps only the newest entries', () => {
    const storage = memoryStorage();
    for (let i = 0; i < 90; i += 1) setCachedAiResult('s', String(i), { data: i, costUsd: null, model: null }, i, storage);
    expect(getCachedAiResult('s', '0', 1e9, 100, storage)).toBeNull();
    expect(getCachedAiResult('s', '89', 1e9, 100, storage)?.data).toBe(89);
  });

  it('survives broken storage content', () => {
    const storage = memoryStorage();
    storage.setItem('swqbot-ai-cache-v1', 'not json');
    expect(getCachedAiResult('s', 'k', 1e9, 0, storage)).toBeNull();
  });

  it('hashes text stably', () => {
    expect(textHash('abc')).toBe(textHash('abc'));
    expect(textHash('abc')).not.toBe(textHash('abd'));
  });
});
