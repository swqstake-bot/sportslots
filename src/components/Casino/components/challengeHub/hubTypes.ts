/** Stats payloads pushed from challenge hunters into the hub KPI bar. */
export interface HubStatsPayload {
  source: 'casino' | 'telegram' | string
  queued: number
  running: number
  /** Nothing is running or queued yet, but the hunter starts new runs by itself. */
  armed?: boolean
  completed: number
  /** Runs that failed before completion; display only. */
  failed?: number
  bestMulti: number
  ts: number
  /** Session P/L USD (resource mode / lite KPI). */
  profitUsd?: number
  /** Session average bets per second. */
  betsPerSec?: number
}
