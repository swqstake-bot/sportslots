import { useEffect, useSyncExternalStore } from 'react';
import { fetchCurrencyRates } from '../components/Casino/api/stakeChallenges';
import { hasMarketRates } from '../components/Casino/utils/currencyRates';

export type UsdRatesMap = Record<string, number>;

const REFRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;

/** Fester Startwert: ein neues Objekt je Abfrage würde React endlos neu zeichnen. */
let rates: UsdRatesMap = Object.freeze({}) as UsdRatesMap;
let timer: ReturnType<typeof setTimeout> | null = null;
let pending: Promise<UsdRatesMap> | null = null;
const listeners = new Set<() => void>();

/** Dieselben Kurse wie im Casino. Ohne Verbindung bleiben die letzten bekannten stehen. */
export function loadSportsFxRates(): Promise<UsdRatesMap> {
  pending ??= (async () => {
    let fresh: UsdRatesMap | null = null;
    try {
      fresh = (await fetchCurrencyRates('')) as UsdRatesMap;
    } catch {
      /* unten wird es erneut versucht */
    }
    const good = hasMarketRates(fresh);
    if (fresh && (good || !hasMarketRates(rates))) {
      rates = fresh;
      listeners.forEach((listener) => listener());
    }
    if (timer) clearTimeout(timer);
    timer = listeners.size ? setTimeout(() => void loadSportsFxRates(), good ? REFRESH_MS : RETRY_MS) : null;
    return rates;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

const current = () => rates;

export function useSportsFxRates() {
  const usdRates = useSyncExternalStore(subscribe, current, current);
  useEffect(() => {
    if (!timer) void loadSportsFxRates();
  }, []);
  return { usdRates, refreshRates: loadSportsFxRates };
}
