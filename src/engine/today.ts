import { create } from 'zustand'

/**
 * Ergebnis je Tag und Bereich. Jeder Bot meldet das Netto seines Laufs; hier zählt nur, was sich seit der
 * letzten Meldung geändert hat. So stimmen auch nachträglich berichtigte Gewinne.
 */
export type TodayArea = 'slots' | 'originals' | 'bonus-hunt' | 'hunter' | 'telegram' | 'balance'
export interface AreaResult { net: number; wagered: number }
export type Days = Record<string, Partial<Record<TodayArea, AreaResult>>>

const KEY = 'pult-days'
const KEEP_DAYS = 60
const SAVE_MS = 3000
/** 1.0.362 zählte Gewinne der Jagd doppelt, wenn Konto und Spiel verschiedene Währungen hatten. */
const FAULTY_HUNT_KEY = 'pult-days-1.0.362'

const last = new Map<string, AreaResult>()
let timer: ReturnType<typeof setTimeout> | null = null

/** Tag nach der Uhr des Rechners, zum Beispiel 2027-01-01 */
export function dayKey(at: number | Date = Date.now()): string {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function areaOf(runId: string): TodayArea | null {
  if (runId.startsWith('slot-')) return 'slots'
  if (runId.startsWith('originals-')) return 'originals'
  if (runId === 'bonus-hunt') return 'bonus-hunt'
  if (runId === 'casino-hunter') return 'hunter'
  if (runId === 'casino-telegram') return 'telegram'
  if (runId === 'casino-balance') return 'balance'
  return null
}

function load(): Days {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || '{}') as Days
    const days = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
    if (localStorage.getItem(FAULTY_HUNT_KEY) === null) {
      localStorage.setItem(FAULTY_HUNT_KEY, JSON.stringify(days))
      for (const day of Object.values(days)) delete day?.hunter
      localStorage.setItem(KEY, JSON.stringify(days))
    }
    return days
  } catch {
    return {}
  }
}

export const useDaysStore = create<{ days: Days }>(() => ({ days: load() }))

function save() {
  timer = null
  try {
    localStorage.setItem(KEY, JSON.stringify(useDaysStore.getState().days))
  } catch {
    /* voller Speicher: die Anzeige stimmt bis zum Neustart weiter */
  }
}

/** Vor dem Schließen sichern, statt auf die Uhr zu warten. */
export function saveDaysNow(): void {
  if (!timer) return
  clearTimeout(timer)
  save()
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', saveDaysNow)

/** `net` und `wagered` gelten für den ganzen Lauf. Fehlt etwas oder ist noch nichts gesetzt, beginnt ein neuer Lauf. */
export function trackRun(id: string, net: number | null | undefined, wagered: number | null | undefined, now = Date.now()): void {
  const area = areaOf(id)
  if (!area) return
  if (typeof net !== 'number' || typeof wagered !== 'number' || !Number.isFinite(net) || !Number.isFinite(wagered) || wagered <= 0) {
    last.delete(id)
    return
  }
  const before = last.get(id)
  // Weniger Umsatz als vorher heißt: neuer Lauf. Ein Hauch weniger kommt vom Wechselkurs.
  const base = before && wagered >= before.wagered * 0.98 ? before : { net: 0, wagered: 0 }
  const change = { net: net - base.net, wagered: wagered - base.wagered }
  last.set(id, { net, wagered })
  if (Math.abs(change.net) < 1e-9 && Math.abs(change.wagered) < 1e-9) return
  useDaysStore.setState(({ days }) => {
    const key = dayKey(now)
    const day = days[key] ?? {}
    const old = day[area] ?? { net: 0, wagered: 0 }
    const next: Days = { ...days, [key]: { ...day, [area]: { net: old.net + change.net, wagered: old.wagered + change.wagered } } }
    const keys = Object.keys(next).sort()
    for (const expired of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete next[expired]
    return { days: next }
  })
  timer ??= setTimeout(save, SAVE_MS)
}

/** Lauf vorbei: das Ergebnis des Tages bleibt, der nächste Lauf zählt ab null. */
export function endRun(id: string): void {
  last.delete(id)
}
