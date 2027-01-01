import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { useStakeSiteStore } from '../store/stakeSiteStore'
import { endRun, trackRun } from './today'

/**
 * Stopp-Funktion und Netto je laufendem Bot, unter derselben Kennung wie die
 * Workspace-Session. Die Leiste „Läuft gerade“ liest nur hier; die Bots selbst
 * bleiben Eigentümer ihres Laufs.
 */
interface RunInfo {
  /** Netto des Laufs in USD; fehlt, solange der Bot keins meldet. */
  netUsd: Record<string, number>
}

const stops = new Map<string, () => void>()

export const useRunInfoStore = create<RunInfo>(() => ({ netUsd: {} }))

export function setRunStop(id: string, stop: (() => void) | null): void {
  if (stop) stops.set(id, stop)
  else stops.delete(id)
}

export function setRunNet(id: string, netUsd: number | null | undefined, wageredUsd?: number | null): void {
  // Auf Stake.eu wird um Gold und Sweeps gespielt, das gehört nicht in eine Dollar-Summe.
  if (wageredUsd !== undefined && useStakeSiteStore.getState().preferredSite !== 'eu') trackRun(id, netUsd, wageredUsd)
  const value = typeof netUsd === 'number' && Number.isFinite(netUsd) ? Math.round(netUsd * 100) / 100 : null
  useRunInfoStore.setState((current) => {
    if (value === null) {
      if (!(id in current.netUsd)) return current
      const netUsd = { ...current.netUsd }
      delete netUsd[id]
      return { netUsd }
    }
    if (current.netUsd[id] === value) return current
    return { netUsd: { ...current.netUsd, [id]: value } }
  })
}

export function clearRun(id: string): void {
  setRunStop(id, null)
  setRunNet(id, null)
  endRun(id)
}

/** false, wenn der Bot keine Stopp-Funktion gemeldet hat oder sie fehlschlug. */
export function stopRun(id: string): boolean {
  const stop = stops.get(id)
  if (!stop) return false
  try {
    stop()
    return true
  } catch (error) {
    console.error(`[runs] stop ${id} failed`, error)
    return false
  }
}

/** Stoppt alle und liefert die Kennungen, die sich nicht stoppen ließen. Ein Fehler hält die übrigen nicht auf. */
export function stopRuns(ids: string[]): string[] {
  return ids.filter((id) => !stopRun(id))
}

/**
 * Meldet Stopp und Netto eines Bots, solange seine Komponente lebt. Verschwindet sie,
 * endet auch der Lauf: sonst würde er unsichtbar weiterspielen.
 * `onUnmount` nur angeben, wenn `stop` mehr tut als den Lauf zu beenden (z. B. Warteschlange löschen).
 * Mit `wageredUsd`, dem Umsatz des Laufs, zählt das Ergebnis auch in der Summe von heute.
 */
export function useRunControl(id: string, stop: () => void, netUsd?: number | null, onUnmount: () => void = stop, wageredUsd?: number | null): void {
  const latest = useRef({ stop, onUnmount })
  useEffect(() => {
    latest.current = { stop, onUnmount }
  })
  useEffect(() => {
    setRunStop(id, () => latest.current.stop())
    return () => {
      latest.current.onUnmount()
      clearRun(id)
    }
  }, [id])
  useEffect(() => {
    setRunNet(id, netUsd, wageredUsd)
  }, [id, netUsd, wageredUsd])
}
