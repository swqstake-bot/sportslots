/** Stake-Limits: „Request limit reached.“, HTTP 429, „Too many requests“. */
export function isRateLimitMessage(message) {
  return /request limit|rate.?limit|too many requests|\b429\b/i.test(String(message || ''))
}

const WAITS_MS = [5000, 10000, 20000, 30000, 60000]
const MAX_FRUITLESS_WAITS = 6
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Lädt alle Einträge; meldet die API ein Limit, wird gewartet und der Eintrag wiederholt statt verworfen.
 * Nach dem ersten Limit geht es einzeln und mit größerem Abstand weiter.
 * Bringt mehrmaliges Warten keinen einzigen Erfolg, wird abgebrochen (der Rest kommt als Fehler zurück).
 * @param {string[]} ids
 * @param {(id: string) => Promise<any>} fetchOne liefert bei Limit ein Objekt mit rateLimited: true
 * @param {{ concurrency?: number, delayMs?: number, sleep?: Function, onProgress?: Function }} [opts]
 * @returns {Promise<any[]>} Ergebnisse in der Reihenfolge von ids
 */
export async function fetchAllRateLimited(ids, fetchOne, opts = {}) {
  const { delayMs = 150, sleep = defaultSleep, onProgress } = opts
  let concurrency = opts.concurrency ?? 3
  let delay = delayMs
  const results = new Array(ids.length).fill(null)
  let queue = ids.map((_, i) => i)
  let fruitlessWaits = 0

  while (queue.length) {
    const batch = queue.slice(0, concurrency)
    queue = queue.slice(batch.length)
    const settled = await Promise.all(batch.map((i) => fetchOne(ids[i])))
    const limited = []
    settled.forEach((r, k) => {
      results[batch[k]] = r
      if (r?.rateLimited) limited.push(batch[k])
    })
    if (limited.length < batch.length) fruitlessWaits = 0
    const done = ids.length - queue.length - limited.length

    if (limited.length) {
      queue = [...limited, ...queue]
      if (fruitlessWaits >= MAX_FRUITLESS_WAITS) {
        for (const i of queue) results[i] = results[i] || { ...settled[batch.indexOf(limited[0])], iid: ids[i] }
        break
      }
      const wait = WAITS_MS[Math.min(fruitlessWaits, WAITS_MS.length - 1)]
      fruitlessWaits += 1
      concurrency = 1
      delay = Math.min(1500, delay * 2)
      onProgress?.(done, ids.length, wait)
      await sleep(wait)
      continue
    }
    onProgress?.(done, ids.length, 0)
    if (queue.length) await sleep(delay)
  }
  return results
}
