/** Abstand der Kontroll-Abfrage, solange der WebSocket nachweislich Guthaben liefert. */
export const RELAXED_BALANCE_POLL_MS = 30_000

/**
 * Entscheidet, ob die Guthaben-Abfrage wirklich nötig ist.
 * Liefert der WebSocket, reicht eine seltene Kontrolle. Zeigt die Kontrolle ein anderes
 * Guthaben, ohne dass der WebSocket etwas gemeldet hat, gilt er als tot und es wird wieder
 * bei jedem Takt abgefragt.
 */
export function createBalancePollGate() {
  let liveWorks = false
  let liveSincePoll = false
  let lastPollAt = 0
  return {
    liveEvent() {
      liveWorks = true
      liveSincePoll = true
    },
    pollStarted(now: number) {
      lastPollAt = now
    },
    pollFinished(changed: boolean) {
      if (changed && !liveSincePoll) liveWorks = false
      liveSincePoll = false
    },
    shouldPoll(now: number) {
      return !liveWorks || now - lastPollAt >= RELAXED_BALANCE_POLL_MS
    },
  }
}
