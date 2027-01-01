/** Slots aus den Aktionen für die Jagd. */
export interface PromotionHunt {
  promoSource: string
  minBetUsd: number
  games: Array<{
    challengeId: string
    gameSlug: string
    gameName: string
    providerId: string
    targetMultiplier: number | null
    beatLeader: boolean
  }>
}

type Receiver = (hunt: PromotionHunt) => void

let receiver: Receiver | null = null
let waiting: PromotionHunt[] = []

/** Die Jagd wird erst beim ersten Öffnen geladen: bis dahin wartet der Auftrag hier. */
export function sendToHunt(hunt: PromotionHunt) {
  if (receiver) receiver(hunt)
  else waiting.push(hunt)
}

export function receiveHunts(next: Receiver): () => void {
  receiver = next
  const pending = waiting
  waiting = []
  for (const hunt of pending) next(hunt)
  return () => {
    if (receiver === next) receiver = null
  }
}
