/** Letzte Ergebnisse eines Slots, gemeinsam für beide Oberflächen. */

export function pendingResult(bet: any) {
  return Boolean(bet?.stoppedBonus || bet?.hubSettlement === 'pending')
}

export function resultMultiplier(bet: any): number | null {
  if (pendingResult(bet)) return null
  if (bet?.betAmount == null || bet?.winAmount == null) return null
  const stake = Number(bet?.betAmount)
  const payout = Number(bet?.winAmount)
  if (!Number.isFinite(stake) || stake <= 0 || !Number.isFinite(payout) || payout < 0) return null
  // Both values are the original minor units of this one result's currency.
  return payout / stake
}

export function newestResults(bets: any[], count = 6) {
  if (bets.length < 2) return bets
  const firstAt = Number(bets[0]?.addedAt) || 0
  const lastAt = Number(bets[bets.length - 1]?.addedAt) || 0
  return firstAt > lastAt ? bets.slice(0, count) : bets.slice(-count).reverse()
}
