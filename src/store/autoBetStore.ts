import type { StakeMode } from '../utils/stakeSizing';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AutoBetStrategy =
  | 'Smart'
  | 'Conservative'
  | 'Aggressive'
  | 'Balanced'
  | 'Favorites'
  | 'Underdogs'
  | 'Diverse'
  | 'ValueHunter'
  | 'Momentum'
  | 'Martingale'
  | 'Fibonacci'
  | 'Kelly'
  | 'Value'
  /** Zufällige Auswahl unter Kandidaten, deren Quoten bereits zwischen Min und Max liegen */
  | 'RandomOdds';

export interface AutoBetLog {
  id: string;
  timestamp: number;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  correlationId?: string;
  source?: string;
}

export interface AutoBetSettings {
  strategy: AutoBetStrategy;
  minOdds: number;
  maxOdds: number;
  minLegs: number;
  maxLegs: number;
  gameType: 'live' | 'upcoming' | 'all'; // New field for game type selection
  sportSlug: string; // New field for sport selection (slug or 'all')
  preferLiveGames: boolean; // Deprecated, kept for compatibility
  preferUpcomingGames: boolean; // Deprecated, kept for compatibility
  ignoreLiveGames: boolean;
  /** Only fixtures whose kickoff is today (local calendar day). */
  onlyToday: boolean;
  /** Inclusive local YYYY-MM-DD upper bound for kickoff; ignored when onlyToday is on. Empty = no cap. */
  maxKickoffDate: string;
  onlyEsport: boolean;
  amount: number; // Base stake amount
  currency: string; // Currency to use
  numberOfBets: number;
  eventFilter: string;
  /** Comma-separated: market/outcome text must contain at least one (empty = all). */
  marketIncludeKeywords: string;
  /** Comma-separated: skip if market/outcome text contains any keyword. */
  marketExcludeKeywords: string;
  /** Comma-separated: outcome name must contain at least one (empty = over/under both). */
  outcomeIncludeKeywords: string;
  /** Picker: sport slug from Sport list — then load tournaments */
  eventTournamentSport: string;
  /** Category slug (e.g. ufc) */
  eventTournamentCategory: string;
  /** Tournament slug (e.g. ufc-fight-night-...) */
  eventTournamentSlug: string;
  /** Optional fallback: paste full Stake URL; clears picker when set */
  eventTournamentUrl: string;
  /** With tournament scope: each bet uses as many legs as distinct fixtures (capped by Max Legs), not random Min–Max */
  fillUpEventMaxLegs: boolean;
  scanLimit?: number;
  enabled: boolean;
  
  // New Logic Settings
  fillUp: boolean; // If true, retry every 3 mins when active sport bets limit reached
  coverWithShield: boolean; // If true, place duplicate bet with shield after normal bet

  /** Odds changes accepted by Stake when placing: any = accept every change, none = reject if odds moved. */
  oddsChange: 'any' | 'none';
  /** Max. open/placed slips containing the same outcome (0 = no cap). */
  maxSlipsPerOutcome: number;
  /** Stop when this session's settled result is ≤ −X USD (0 = off). */
  stopLossUsd: number;
  /** Stop when this session's settled result is ≥ +X USD (0 = off). */
  takeProfitUsd: number;
  /** Stop when this session's total stake would exceed X USD (0 = off). */
  sessionMaxInvestUsd: number;
  /** Stop when today's AutoBet stake would exceed X USD (0 = off). */
  dailyStakeLimitUsd: number;
  /** Build and log slips without placing them (test a profile). */
  dryRun: boolean;
  /** How the stake per slip is chosen: fixed amount, % of balance, or fractional Kelly from own results. */
  stakeMode: StakeMode;
  /** stakeMode 'balancePct': percent of the current balance per slip. */
  stakeBalancePct: number;
  /** stakeMode 'kelly': share of the full Kelly stake (0.25 = quarter Kelly). */
  kellyFraction: number;
  /** Lower / upper bound in USD for balancePct and kelly (max 0 = no cap). */
  stakeMinUsd: number;
  stakeMaxUsd: number;

  // Stake Shield Settings
  stakeShield: {
    enabled: boolean;
    legsThatCanLose: number;
    strictMode: boolean; // Skip bet if Shield unavailable
  };
}

/** Counters of the last AutoBet scan (not persisted); input for "Why no bets?". */
export interface AutoBetScanDiagnostics {
  at: number;
  sports: string[];
  gameType: string;
  fixtures: number;
  candidates: number;
  rejections: Record<string, number>;
}

export interface AutoBetState {   
  settings: AutoBetSettings;
  logs: AutoBetLog[];
  isRunning: boolean;
  isModalOpen: boolean;
  placedCount: number;
  skippedCount: number;
  scannedCount: number;
  investedUsd: number;
  lastScanAt: number | null;
  lastScan: AutoBetScanDiagnostics | null;
  
  updateSettings: (settings: Partial<AutoBetSettings>) => void;
  start: () => void;
  stop: () => void;
  addLog: (message: string, type?: AutoBetLog['type']) => void;
  addRuntimeLog: (message: string, source: string, correlationId?: string, type?: AutoBetLog['type']) => void;
  clearLogs: () => void;
  resetSessionStats: () => void;
  bumpPlaced: (investUsd?: number) => void;
  bumpSkipped: (n?: number) => void;
  bumpScanned: (n: number) => void;
  updateHeartbeat: () => void;
  setLastScan: (scan: AutoBetScanDiagnostics) => void;
  openModal: () => void;
  closeModal: () => void;
}

export const DEFAULT_SETTINGS: AutoBetSettings = {
  strategy: 'Smart',
  minOdds: 1.2,
  maxOdds: 5.0,
  minLegs: 2,
  maxLegs: 5,
  gameType: 'upcoming', // Default to upcoming
  sportSlug: 'all', // Default to all sports
  preferLiveGames: false,
  preferUpcomingGames: true,
  ignoreLiveGames: false,
  onlyToday: false,
  maxKickoffDate: '',
  onlyEsport: false,
  amount: 0.00001, // Safe default
  currency: 'usd',
  numberOfBets: 10,
  eventFilter: '',
  marketIncludeKeywords: '',
  marketExcludeKeywords: '',
  outcomeIncludeKeywords: '',
  eventTournamentSport: '',
  eventTournamentCategory: '',
  eventTournamentSlug: '',
  eventTournamentUrl: '',
  fillUpEventMaxLegs: false,
  enabled: false,
  fillUp: false,
  coverWithShield: false,
  oddsChange: 'any',
  maxSlipsPerOutcome: 0,
  stopLossUsd: 0,
  takeProfitUsd: 0,
  sessionMaxInvestUsd: 0,
  dailyStakeLimitUsd: 0,
  dryRun: false,
  stakeMode: 'fixed',
  stakeBalancePct: 1,
  kellyFraction: 0.25,
  stakeMinUsd: 0.1,
  stakeMaxUsd: 10,
  stakeShield: {
    enabled: false,
    legsThatCanLose: 1,
    strictMode: false,
  },
};

export const useAutoBetStore = create<AutoBetState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SETTINGS,
      logs: [],
      isRunning: false,
      isModalOpen: false,
      placedCount: 0,
      skippedCount: 0,
      scannedCount: 0,
      investedUsd: 0,
      lastScanAt: null,
      lastScan: null,

      updateSettings: (newSettings) => set((state) => ({
        settings: { ...state.settings, ...newSettings },
      })),

      start: () => set({ isRunning: true }),
      stop: () => set({ isRunning: false, lastScanAt: null }),

      addLog: (message, type = 'info') =>
        set((state) => {
          const next = [
            {
              id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
              timestamp: Date.now(),
              message,
              type,
            },
            ...state.logs,
          ].slice(0, 100);
          try {
            localStorage.setItem(
              'autobet_logs_backup',
              JSON.stringify({ savedAt: Date.now(), logs: next.slice(0, 50) })
            );
          } catch {
            /* ignore quota / private mode */
          }
          return { logs: next };
        }),

      addRuntimeLog: (message, source, correlationId, type = 'info') =>
        set((state) => {
          const next = [
            {
              id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
              timestamp: Date.now(),
              message,
              type,
              source,
              correlationId,
            },
            ...state.logs,
          ].slice(0, 150);
          return { logs: next };
        }),

      clearLogs: () => set({ logs: [] }),

      resetSessionStats: () => set({ placedCount: 0, skippedCount: 0, scannedCount: 0, investedUsd: 0 }),
      bumpPlaced: (investUsd = 0) =>
        set((state) => ({
          placedCount: state.placedCount + 1,
          investedUsd: state.investedUsd + Math.max(0, investUsd),
        })),
      bumpSkipped: (n = 1) =>
        set((state) => ({ skippedCount: state.skippedCount + Math.max(0, n) })),
      bumpScanned: (n) =>
        set((state) => ({ scannedCount: state.scannedCount + Math.max(0, n) })),
      updateHeartbeat: () => set({ lastScanAt: Date.now() }),
      setLastScan: (scan) => set({ lastScan: scan }),

      openModal: () => set({ isModalOpen: true }),
      closeModal: () => set({ isModalOpen: false }),
    }),
    {
      name: 'autobet-storage',
      partialize: (state) => ({ settings: state.settings }),
      // Settings saved by older versions lack new fields → fill them from the defaults.
      merge: (persisted, current) => {
        const saved = (persisted as { settings?: Partial<AutoBetSettings> } | undefined)?.settings;
        return {
          ...current,
          settings: {
            ...DEFAULT_SETTINGS,
            ...(saved || {}),
            stakeShield: { ...DEFAULT_SETTINGS.stakeShield, ...(saved?.stakeShield || {}) },
          },
        };
      },
    }
  )
);
