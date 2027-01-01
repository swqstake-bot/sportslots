import { useMemo } from 'react'
import StatsDisplay from '../../StatsDisplay'
import OriginalsProfitChart, { profitsToChartData } from '../../OriginalsProfitChart'
import { formatAmount } from '../../../utils/formatAmount'
import {
  aggregateToStatsSnapshot,
  entryUsdMajors,
  pickLatestSessionBalance,
  recomputeCasinoAggregate,
} from '../../../utils/casinoStatsEngine'
import { useCurrencyRates } from '../../../hooks/useCurrencyRates'
import { mergeCurrencyRates } from '../../../utils/currencyRates'
import { buildTopSessionMultis } from '../../../utils/stakeBetShareId'

export type WorkbenchSessionPublish = {
  instanceId: string
  slug: string
  name: string
  sessionStartAt: number | null
  sessionBetsDeduped: any[]
  stats: any
  /** FX map the slot control values its own stats with. */
  currencyRates?: Record<string, number>
  isRunning?: boolean
  /** Presentation metadata from the actual mounted slot control. */
  hasSession?: boolean
  isStarting?: boolean
  isSpinning?: boolean
  sourceCurrency?: string
  targetCurrency?: string
  betLabel?: string
  error?: string
  /** Eingestellte Spins je Lauf, 0 = ohne Ende. */
  autospinCount?: number
  /** Spins im aktuellen Lauf, null wenn keiner läuft. */
  autospinProgress?: number | null
  /** Noch kein Einsatz gewählt: die erste Session nimmt das kleinste Level. */
  betUnset?: boolean
  /** Gewünschter Einsatz in USD, bis die echten Levels bekannt sind. */
  wantedBetUsd?: number | null
  canStepBet?: boolean
}

type InstanceChip = {
  id: string
  label: string
}

type SlotWorkbenchStatsPanelProps = {
  instances: InstanceChip[]
  sessionsById: Record<string, WorkbenchSessionPublish | undefined>
  filterId: string
  onFilterChange: (id: string) => void
}

function buildCumUsdMajors(bets: any[], rates: Record<string, number>): number[] | null {
  if (!bets?.length) return null
  let cum = 0
  const out: number[] = []
  for (const b of bets) {
    const { betUsd, winUsd } = entryUsdMajors(b, rates)
    cum += winUsd - betUsd
    out.push(Math.round(cum * 100) / 100)
  }
  return out
}

function countBonuses(bets: any[]): number {
  let n = 0
  for (const b of bets || []) {
    if (b?.isBonus || b?.stoppedBonus) n += 1
  }
  return n
}

function enrichBiggestMulti(stats: any, bets: any[]) {
  let biggest = Number(stats?.biggestMultiplier) || 0
  for (const b of bets || []) {
    const bet = Number(b?.betAmount) || 0
    const win = Number(b?.winAmount) || 0
    if (bet > 0 && win > 0) {
      const m = win / bet
      if (m > biggest) biggest = m
    }
  }
  const bonusCount = Math.max(Number(stats?.bonusCount) || 0, countBonuses(bets))
  const next = {
    spins: 0,
    totalWagered: 0,
    totalWon: 0,
    winCount: 0,
    lossCount: 0,
    breakEvenCount: 0,
    biggestWin: 0,
    biggestMultiplier: 0,
    ...(stats || {}),
    bonusCount,
  }
  if (biggest > (next.biggestMultiplier || 0)) next.biggestMultiplier = biggest
  return next
}

function shortenBetId(id: string, max = 16) {
  if (!id || id.length <= max) return id
  return `${id.slice(0, Math.max(6, max - 1))}…`
}

function TopMultisList({ items }: { items: ReturnType<typeof buildTopSessionMultis> }) {
  if (!items.length) return null
  return (
    <div className="slot-wb-top-multis">
      <div className="slot-wb-top-multis-head">Top 10 multis</div>
      <ol className="slot-wb-top-multis-list">
        {items.map((row, i) => {
          const multiLabel = `${row.multi.toFixed(2)}×`
          const id = row.shareId
          return (
            <li key={`${multiLabel}:${id ?? i}:${i}`} className="slot-wb-top-multis-row">
              <span className="slot-wb-top-multis-rank">{i + 1}</span>
              <span className="slot-wb-top-multis-x tabular-nums">{multiLabel}</span>
              {id ? (
                <span className="slot-wb-top-multis-id">
                  <span className="slot-wb-top-multis-id-text" title={id}>
                    {shortenBetId(id, 18)}
                  </span>
                  <button
                    type="button"
                    className="terminal-copy-btn"
                    title={`Copy bet id (${id})`}
                    onClick={() => {
                      void navigator?.clipboard?.writeText(id)
                    }}
                  >
                    Copy
                  </button>
                </span>
              ) : (
                <span className="slot-wb-top-multis-id-text">—</span>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

export function SlotWorkbenchStatsPanel({
  instances,
  sessionsById,
  filterId,
  onFilterChange,
}: SlotWorkbenchStatsPanelProps) {
  // Without rates every non-stablecoin spin (BTC/ETH/LTC…) was "FX not valued" and counted as 0 USD.
  // Session rates win so the All totals match the per-slot stats.
  const ownRates = useCurrencyRates() as Record<string, number>
  const currencyRates: Record<string, number> = useMemo(
    () => mergeCurrencyRates(ownRates, ...instances.map((i) => sessionsById[i.id]?.currencyRates)),
    [ownRates, instances, sessionsById]
  )
  const activeFilter = filterId === 'all' || instances.some((i) => i.id === filterId) ? filterId : 'all'

  const { stats, chartCum, chartDomainKey, titleSuffix, spinCount, topMultis } = useMemo(() => {
    if (activeFilter !== 'all') {
      const session = sessionsById[activeFilter]
      const bets = Array.isArray(session?.sessionBetsDeduped) ? session.sessionBetsDeduped : []
      const statsOne = enrichBiggestMulti(session?.stats, bets)
      return {
        stats: statsOne,
        chartCum: buildCumUsdMajors(bets, currencyRates),
        chartDomainKey: session?.sessionStartAt ?? `one:${activeFilter}`,
        titleSuffix: session?.name || instances.find((i) => i.id === activeFilter)?.label || 'Slot',
        spinCount: bets.length,
        topMultis: buildTopSessionMultis(bets, 10),
      }
    }

    const merged: any[] = []
    let earliestStart: number | null = null
    for (const inst of instances) {
      const session = sessionsById[inst.id]
      const bets = Array.isArray(session?.sessionBetsDeduped) ? session.sessionBetsDeduped : []
      for (const b of bets) merged.push(b)
      const start = Number(session?.sessionStartAt)
      if (Number.isFinite(start) && start > 0) {
        earliestStart = earliestStart == null ? start : Math.min(earliestStart, start)
      }
    }
    merged.sort((a, b) => (Number(a?.addedAt) || 0) - (Number(b?.addedAt) || 0))
    // Sessions are already deduped per slot — do not cross-dedupe (same stake/loss on two
    // slots within 2.5s would collapse incorrectly).
    const deduped = merged
    const agg = recomputeCasinoAggregate(deduped, currencyRates)
    // Balance raw is in the last spin's currency — value it in that currency, not as USD.
    const aggStats = aggregateToStatsSnapshot(agg, {
      rates: currencyRates,
      effectiveTarget: agg.lastCurrency || 'usd',
    })
    const sessionBalance = pickLatestSessionBalance(instances.map((i) => sessionsById[i.id]))
    const statsAll = enrichBiggestMulti(
      sessionBalance != null ? { ...aggStats, currentBalance: sessionBalance } : aggStats,
      deduped
    )
    return {
      stats: statsAll,
      chartCum: buildCumUsdMajors(deduped, currencyRates),
      chartDomainKey: earliestStart ?? `all:${instances.map((i) => i.id).join(',')}`,
      titleSuffix: 'All slots',
      spinCount: deduped.length,
      topMultis: buildTopSessionMultis(deduped, 10),
    }
  }, [activeFilter, sessionsById, instances, currencyRates])

  const chartData = useMemo(() => {
    if (!chartCum?.length) return null
    return profitsToChartData([0, ...chartCum])
  }, [chartCum])

  const lastMajor = chartCum?.length ? chartCum[chartCum.length - 1]! : 0
  const lastNetCents = Math.round(lastMajor * 100)
  const hasSpins = (Number(stats?.spins) || 0) > 0 || spinCount > 0

  return (
    <aside className="slot-wb-stats-panel">
      <div className="slot-wb-col-title">Statistics</div>
      <div className="slot-wb-stats-filters" role="tablist" aria-label="Stats scope">
        <button
          type="button"
          role="tab"
          aria-selected={activeFilter === 'all'}
          className={`slot-wb-stats-chip${activeFilter === 'all' ? ' is-active' : ''}`}
          onClick={() => onFilterChange('all')}
        >
          All
        </button>
        {instances.map((inst) => (
          <button
            key={inst.id}
            type="button"
            role="tab"
            aria-selected={activeFilter === inst.id}
            className={`slot-wb-stats-chip${activeFilter === inst.id ? ' is-active' : ''}`}
            onClick={() => onFilterChange(inst.id)}
            title={inst.label}
          >
            {inst.label}
          </button>
        ))}
      </div>

      {!hasSpins ? (
        <p className="slot-wb-stats-empty">
          Start a session, then spin — stats for {activeFilter === 'all' ? 'all slots' : 'this slot'} appear here.
        </p>
      ) : (
        <>
          <StatsDisplay stats={stats} currencyCode="usd" compact />
          {chartData && chartData.length >= 2 && (
            <div className="slot-wb-stats-chart">
              <div className="slot-wb-stats-chart-head">
                <span>Session Netto (USD) · {titleSuffix}</span>
                <span className="tabular-nums">
                  {lastMajor >= 0 ? '+' : ''}
                  {formatAmount(lastNetCents, 'usd')} · {spinCount} spins
                </span>
              </div>
              <div className="slot-wb-stats-chart-body">
                <OriginalsProfitChart
                  chartData={chartData}
                  height={100}
                  domainResetKey={chartDomainKey}
                  compact
                />
              </div>
            </div>
          )}
          <TopMultisList items={topMultis} />
        </>
      )}
    </aside>
  )
}

export default SlotWorkbenchStatsPanel
