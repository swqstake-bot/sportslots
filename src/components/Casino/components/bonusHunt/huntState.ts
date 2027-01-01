export interface HuntSlotState {
  status: 'waiting' | 'spinning' | 'done' | 'stopped'
  spins?: number
  totalWagered?: number
  bonusWin?: number
  multiWin?: number
  scatterCount?: number | null
  skipped?: boolean
  stoppedLoss?: boolean
  balanceEmpty?: boolean
  error?: string
  note?: string
}

export function hasFoundBonus(state: HuntSlotState | undefined): boolean {
  return state?.status === 'done' && (state.bonusWin != null || state.multiWin != null)
}

/** Slots ohne Bonus, bei denen sich ein weiterer Versuch lohnt. Ein zu hoher Mindesteinsatz ändert sich dadurch nicht. */
export function openHuntSlugs(huntState: Record<string, HuntSlotState>): string[] {
  return Object.entries(huntState).filter(([, state]) => !hasFoundBonus(state) && !state.note).map(([slug]) => slug)
}
