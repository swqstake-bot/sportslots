/** Welche Challenges neu in die Warteschlange gehören: je Slot und Währung höchstens eine gleichzeitig. */
export function pickForQueue({ challenges, queue, runs, processed, dismissed, source }) {
  const key = (slug, currency) => `${slug || ''}|${currency || source}`.toLowerCase()
  const busy = new Set(queue.map((item) => key(item.slotSlug, item.sourceCurrency)))
  for (const run of runs) if (run?.status === 'running') busy.add(key(run.slotSlug, run.runSourceCurrency))

  return challenges.filter((challenge) => {
    if (processed.has(challenge.id) || dismissed.has(challenge.id)) return false
    const own = key(challenge.gameSlug || challenge.game?.slug)
    if (busy.has(own)) return false
    busy.add(own)
    return true
  })
}

/** Grenze in Dollar, 0 ist aus. */
export function reachedLimit(netUsd, { stopLoss = 0, stopProfit = 0 }) {
  if (stopLoss > 0 && netUsd <= -stopLoss) return 'stop_loss'
  if (stopProfit > 0 && netUsd >= stopProfit) return 'stop_profit'
  return null
}
