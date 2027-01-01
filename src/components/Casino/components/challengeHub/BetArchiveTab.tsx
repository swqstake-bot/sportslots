import { useCallback, useEffect, useMemo, useState } from 'react'
import { useT } from '../../../../i18n/useT'
import { Chart, Fact } from '../../../Pult/kit'
import { formatCount, formatNet, formatTimes, formatUsd, netTone } from '../../../Pult/pultFormat'
import { addToSeries, emptySeries } from '../../../../utils/series'
import { loadRecentBets } from '../../utils/betHistoryDb'
import { fetchCurrencyRates } from '../../api/stakeChallenges'
import { aggregateToStatsSnapshot, applyCasinoSpinToAggregate, createEmptyCasinoAggregate } from '../../utils/casinoStatsEngine'
import { formatAmount } from '../../utils/formatAmount'
import { deriveTopSlots, deriveTopWins, mergeTopEntries } from '../../utils/topDomain'

const LIMITS = [5_000, 50_000, 250_000, 1_000_000]
const LIMIT_KEY = 'slotbot_archive_limit_v1'

function storedLimit(): number {
  const value = Number(localStorage.getItem(LIMIT_KEY))
  return LIMITS.includes(value) ? value : 50_000
}

/** Alle gespeicherten Casino-Spins, umgerechnet in Dollar. */
export function BetArchiveTab({ accessToken }: { accessToken: string }) {
  const t = useT()
  const [rows, setRows] = useState<any[]>([])
  const [rates, setRates] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(storedLimit)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [recent, fx] = await Promise.all([loadRecentBets(limit), fetchCurrencyRates(accessToken)])
      setRows(Array.isArray(recent) ? recent : [])
      setRates(fx || {})
    } catch (err: any) {
      setError(String(err?.message || err))
    } finally {
      setLoading(false)
    }
  }, [accessToken, limit])

  useEffect(() => {
    localStorage.setItem(LIMIT_KEY, String(limit))
    void load()
  }, [limit, load])

  const view = useMemo(() => {
    let agg = createEmptyCasinoAggregate()
    let line = emptySeries()
    for (const row of [...rows].sort((a, b) => Number(a?.addedAt || 0) - Number(b?.addedAt || 0))) {
      agg = applyCasinoSpinToAggregate(agg, row, rates)
      line = addToSeries(line, (agg.totalWonUsdMajor || 0) - (agg.totalWageredUsdMajor || 0))
    }
    const snapshot = aggregateToStatsSnapshot(agg, { rates, effectiveTarget: 'usd' })
    const top = mergeTopEntries([], rows)
    return { snapshot, line: line.values, topWins: deriveTopWins(top, 10), topSlots: deriveTopSlots(top, 10) }
  }, [rows, rates])

  const exportJson = () => {
    const { snapshot, topWins, topSlots } = view
    const url = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), rows, snapshot, topWins, topSlots }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `bet-archive-${Date.now()}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const wagered = view.snapshot.totalWagered / 100
  const won = view.snapshot.totalWon / 100
  const money = (row: { bestWinAmount?: number; winAmount?: number; currencyCode: string }) => `${formatAmount(row.bestWinAmount ?? row.winAmount ?? 0, row.currencyCode)} ${row.currencyCode.toUpperCase()}`
  const list = (title: string, entries: Array<{ key: string; name: string; multi: number; win: string }>) => (
    <section className="kit-panel">
      <div className="kit-head"><h2>{title}</h2></div>
      <table className="kit-table">
        <thead><tr><th>Slot</th><th>{t('Gewinn', 'Win')}</th><th>{t('Multiplikator', 'Multiplier')}</th></tr></thead>
        <tbody>{entries.map((row) => <tr key={row.key}><td>{row.name}</td><td>{row.win}</td><td>{formatTimes(row.multi)}</td></tr>)}</tbody>
      </table>
    </section>
  )

  return (
    <div className="kit kit-main">
      <section className="kit-panel">
        <div className="kit-head">
          <h2>{t('Gespeicherte Spins', 'Saved spins')}<small>{formatCount(rows.length)}</small></h2>
          <select value={limit} disabled={loading} aria-label={t('Wie viele Spins', 'How many spins')} onChange={(e) => setLimit(Number(e.target.value))}>
            {LIMITS.map((value) => <option key={value} value={value}>{t(`Letzte ${formatCount(value)}`, `Latest ${formatCount(value)}`)}</option>)}
          </select>
          <button type="button" className="pult-btn is-quiet" disabled={loading} onClick={() => void load()}>{loading ? t('Lädt', 'Loading') : t('Neu laden', 'Reload')}</button>
          <button type="button" className="pult-btn is-quiet" disabled={rows.length === 0} onClick={exportJson}>{t('Exportieren', 'Export')}</button>
        </div>
        {error && <p className="kit-alert">{t('Der Verlauf konnte nicht geladen werden', 'The history could not be loaded')}: {error}</p>}
        {rows.length === 0 ? (!loading && !error && <p className="kit-empty">{t('Noch keine Spins gespeichert. Sie erscheinen hier, sobald ein Slot läuft.', 'No spins saved yet. They appear here as soon as a slot runs.')}</p>) : (
          <>
            <dl className="kit-facts">
              <Fact label={t('Ergebnis', 'Result')} tone={netTone(won - wagered)}>{formatNet(won - wagered)}</Fact>
              <Fact label={t('Umsatz', 'Wagered')}>{formatUsd(wagered)}</Fact>
              <Fact label={t('Gewonnen', 'Won')}>{formatUsd(won)}</Fact>
              <Fact label={t('Bester Multiplikator', 'Best multiplier')}>{formatTimes(Number(view.snapshot.biggestMultiplier) || 0)}</Fact>
            </dl>
            <Chart values={view.line} label={t('Ergebnis im Verlauf', 'Result over time')} />
          </>
        )}
      </section>
      {rows.length > 0 && (
        <div className="kit-pair">
          {list(t('Größte Gewinne', 'Biggest wins'), view.topWins.map((row) => ({ key: row.key, name: row.slotName, multi: row.multiplier, win: money(row) })))}
          {list(t('Beste Slots', 'Best slots'), view.topSlots.map((row) => ({ key: row.slotName, name: row.slotName, multi: row.bestMulti, win: money(row) })))}
        </div>
      )}
    </div>
  )
}
