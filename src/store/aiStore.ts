import { create } from 'zustand';
import { aiClient, type AiStatus } from '../services/aiClient';

interface AiState {
  status: AiStatus | null;
  loading: boolean;
  refresh: () => Promise<AiStatus | null>;
}

/** Cached AI status (key set?, model, monthly cost). Refreshed after every AI call and settings change. */
export const useAiStore = create<AiState>((set) => ({
  status: null,
  loading: false,
  refresh: async () => {
    set({ loading: true });
    try {
      const status = await aiClient.status();
      set({ status, loading: false });
      return status;
    } catch {
      set({ loading: false });
      return null;
    }
  },
}));
