import { useMemo } from 'react'
import { dayKey, useDaysStore, type AreaResult, type TodayArea } from '../engine/today'
import { useBetJournalStore } from '../store/betJournalStore'

export type ResultArea = TodayArea | 'sport'
export interface ResultDay { day: string; net: number; wagered: number; areas: Array<[ResultArea, AreaResult]> }

/** Ergebnis je Tag, neuester zuerst: Casino aus den Läufen, Sport aus den abgerechneten Scheinen von AutoBet und Kopieren. */
export function useResultDays(): ResultDay[] {
  const days = useDaysStore((s) => s.days)
  const entries = useBetJournalStore((s) => s.entries)
  const sport = useMemo(() => {
    const byDay: Record<string, AreaResult> = {}
    for (const bet of Object.values(entries)) {
      if (bet.source === 'untagged' || bet.result === 'pending' || bet.result === 'void' || !bet.settledAt || bet.stakeUsd == null || bet.payoutUsd == null) continue
      const sum = (byDay[dayKey(bet.settledAt)] ??= { net: 0, wagered: 0 })
      sum.net += bet.payoutUsd - bet.stakeUsd
      sum.wagered += bet.stakeUsd
    }
    return byDay
  }, [entries])
  return useMemo(() => [...new Set([...Object.keys(days), ...Object.keys(sport)])].sort().reverse().map((day) => {
    const areas = (Object.entries({ ...days[day], ...(sport[day] && { sport: sport[day] }) }) as Array<[ResultArea, AreaResult]>).sort((a, b) => b[1].wagered - a[1].wagered)
    return { day, areas, net: areas.reduce((sum, [, r]) => sum + r.net, 0), wagered: areas.reduce((sum, [, r]) => sum + r.wagered, 0) }
  }), [days, sport])
}
