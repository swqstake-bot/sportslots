

export function pctOrMultiplierToRatio(v: number): number {
  if (v <= 0) return 0
  return v >= 10 ? v / 100 : v
}

/** Lightweight B2B streak tracker for workbench extended stops. */
export type B2bRuntimeState = {
  chainWins: number
  runningProduct: number
}

export function createB2bRuntime(): B2bRuntimeState {
  return { chainWins: 0, runningProduct: 1 }
}

export function recordB2bWin(state: B2bRuntimeState, multi: number, enabled: boolean): number {
  if (!enabled || multi <= 0) {
    recordB2bLoss(state)
    return 0
  }
  state.chainWins += 1
  state.runningProduct *= multi
  return state.runningProduct
}

export function recordB2bLoss(state: B2bRuntimeState): void {
  state.chainWins = 0
  state.runningProduct = 1
}
