import { useEffect, useRef, useState } from 'react'

/** Gibt einen schnell wechselnden Wert höchstens alle everyMs weiter: Verläufe müssen nicht bei jedem Spin neu gerechnet werden. */
export function useSampled<T>(value: T, everyMs: number): T {
  const [sampled, setSampled] = useState(value)
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  }, [value])
  const upToDate = sampled === value
  useEffect(() => {
    if (upToDate) return
    // Übernimmt den Stand beim Ablauf, nicht den vom Start der Uhr.
    const timer = setTimeout(() => setSampled(latest.current), everyMs)
    return () => clearTimeout(timer)
  }, [sampled, upToDate, everyMs])
  return sampled
}
