import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AutoCashoutMode, AutoCashoutRule } from '../utils/autoCashoutRule';

export interface AutoCashoutState extends AutoCashoutRule {
  enabled: boolean;
  /** Seconds between background checks. */
  intervalSec: number;
  /** Runtime only (not persisted). */
  lastRunAt: number | null;
  lastCheckedCount: number;
  cashedCount: number;
  setEnabled: (enabled: boolean) => void;
  update: (patch: Partial<AutoCashoutRule & { intervalSec: number }>) => void;
  markRun: (checked: number, cashed: number) => void;
}

const DEFAULTS: AutoCashoutRule & { enabled: boolean; intervalSec: number } = {
  enabled: false,
  mode: 'usd' as AutoCashoutMode,
  targetUsd: 500,
  targetMultiple: 3,
  maxOpenLegs: 0,
  minFairPct: 0,
  intervalSec: 60,
};

export const useAutoCashoutStore = create<AutoCashoutState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      lastRunAt: null,
      lastCheckedCount: 0,
      cashedCount: 0,
      setEnabled: (enabled) => set({ enabled }),
      update: (patch) => set(patch),
      markRun: (checked, cashed) =>
        set((s) => ({ lastRunAt: Date.now(), lastCheckedCount: checked, cashedCount: s.cashedCount + cashed })),
    }),
    {
      name: 'auto-cashout-settings',
      partialize: (s) => ({
        enabled: s.enabled,
        mode: s.mode,
        targetUsd: s.targetUsd,
        targetMultiple: s.targetMultiple,
        maxOpenLegs: s.maxOpenLegs,
        minFairPct: s.minFairPct,
        intervalSec: s.intervalSec,
      }),
    }
  )
);
