import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../../../../i18n/useT'
import { Fact, Num } from '../../../Pult/kit'
import { formatClock, formatCount, formatTimes } from '../../../Pult/pultFormat'
import { fetchCurrencyRates } from '../../api/stakeChallenges'
import { betShareIdRegistry } from '../../utils/betShareIdRegistry'
import { convertToUsd } from '../../utils/monetaryContract'
import {
  DEFAULT_LIVE_BET_THRESHOLDS,
  appendLiveBets,
  computeLiveStats,
  filterLiveBets,
  isHighMultiplier,
  listLiveGames,
  toLiveBet,
  type LiveBet,
  type LiveBetFilter,
  type LiveBetThresholds,
} from '../../utils/liveHouseBets'

const SETTINGS_KEY = 'swq_live_bets_settings_v1'
const FLUSH_MS = 300
const LIVE_WINDOW_MS = 15_000
const RATES_REFRESH_MS = 10 * 60 * 1000
const MAX_ROWS = 60
const MAX_INCOMING = 1000

type Settings = LiveBetThresholds & { filter: LiveBetFilter; game: string }

const FILTERS: LiveBetFilter[] = ['all', 'bonuses', 'high_multiplier', 'high_win']

function loadSettings(): Settings {
  const base: Settings = { ...DEFAULT_LIVE_BET_THRESHOLDS, filter: 'all', game: 'all' }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return base
    const o = JSON.parse(raw) as Partial<Settings>
    return {
      filter: FILTERS.includes(o.filter as LiveBetFilter) ? (o.filter as LiveBetFilter) : base.filter,
      game: typeof o.game === 'string' && o.game ? o.game : base.game,
      highMultiplier: Number(o.highMultiplier) >= 1 ? Number(o.highMultiplier) : base.highMultiplier,
      highWinUsd: Number(o.highWinUsd) >= 1 ? Number(o.highWinUsd) : base.highWinUsd,
    }
  } catch {
    return base
  }
}

function fmtAmount(n: number | null, currency: string): string {
  if (n == null) return '—'
  return `${Number(n.toPrecision(4))} ${currency.toUpperCase()}`
}

type LiveHouseBetsPanelProps = {
  accessToken: string
}

/** Live-Einsätze aller Spieler auf Stake. Hört nur mit, solange die Ansicht offen ist. */
export function LiveHouseBetsPanel({ accessToken }: LiveHouseBetsPanelProps) {
  const t = useT()
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [bets, setBets] = useState<LiveBet[]>([])
  const [live, setLive] = useState(false)
  const [ratesTick, setRatesTick] = useState(0)
  const incomingRef = useRef<LiveBet[]>([])
  const lastFrameAtRef = useRef(0)
  const ratesRef = useRef<Record<string, number>>({})

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      /* storage unavailable */
    }
  }, [settings])

  useEffect(() => {
    const token = accessToken?.trim()
    if (!token) return
    let cancelled = false
    const loadRates = () => {
      void Promise.resolve(fetchCurrencyRates(token))
        .then((rates: Record<string, number> | null | undefined) => {
          if (cancelled || !rates || typeof rates !== 'object') return
          ratesRef.current = rates
          setRatesTick((t) => t + 1)
        })
        .catch(() => {
          /* rates are optional - High win simply stays empty until they load */
        })
    }
    loadRates()
    const ratesTimer = window.setInterval(loadRates, RATES_REFRESH_MS)
    return () => {
      cancelled = true
      window.clearInterval(ratesTimer)
    }
  }, [accessToken])

  useEffect(() => {
    const token = accessToken?.trim()
    if (!token) return
    betShareIdRegistry.ensureListening(token)
    const unsubscribe = betShareIdRegistry.subscribeHouseBets((payload: Record<string, unknown>) => {
      const bet = toLiveBet(payload)
      if (!bet) return
      lastFrameAtRef.current = Date.now()
      const queue = incomingRef.current
      queue.push(bet)
      if (queue.length > MAX_INCOMING) queue.splice(0, queue.length - MAX_INCOMING)
    })
    const flushTimer = window.setInterval(() => {
      const batch = incomingRef.current.splice(0)
      if (batch.length > 0) setBets((prev) => appendLiveBets(prev, batch))
      setLive(Date.now() - lastFrameAtRef.current < LIVE_WINDOW_MS)
    }, FLUSH_MS)
    return () => {
      window.clearInterval(flushTimer)
      unsubscribe()
      betShareIdRegistry.releaseListening(token)
      incomingRef.current = []
      setLive(false)
    }
  }, [accessToken])

  const toUsd = useCallback((amountMajor: number, currency: string): number | null => {
    const converted = convertToUsd(amountMajor, currency, 'major', ratesRef.current) as { usd?: number | null } | null
    const usd = converted?.usd
    return usd != null && Number.isFinite(usd) ? usd : null
  }, [])

  const thresholds = useMemo<LiveBetThresholds>(
    () => ({ highMultiplier: settings.highMultiplier, highWinUsd: settings.highWinUsd }),
    [settings.highMultiplier, settings.highWinUsd]
  )
  const games = useMemo(() => listLiveGames(bets), [bets])
  const rows = useMemo(
    () => filterLiveBets(bets, settings.filter, thresholds, toUsd, settings.game).slice(0, MAX_ROWS),
    // ratesTick: re-evaluate High win once FX rates have loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bets, settings.filter, settings.game, thresholds, toUsd, ratesTick]
  )
  const stats = useMemo(
    () => computeLiveStats(bets, thresholds, toUsd, settings.game),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bets, thresholds, toUsd, settings.game, ratesTick]
  )

  const resetCounters = () => {
    incomingRef.current = []
    setBets([])
  }

  const labels: Record<LiveBetFilter, string> = {
    all: t('Alle', 'All'),
    bonuses: t('Bonus', 'Bonus'),
    high_multiplier: t('Hoher Multiplikator', 'High multiplier'),
    high_win: t('Hoher Gewinn', 'High win'),
  }
  const game = games.includes(settings.game) ? settings.game : 'all'

  return (
    <>
      <div className="kit-head">
        <div className="kit-segment">
          {FILTERS.map((id) => <button key={id} type="button" aria-pressed={settings.filter === id} onClick={() => setSettings((s) => ({ ...s, filter: id }))}>{labels[id]}</button>)}
        </div>
        <span className="kit-note">{live ? t('Verbunden', 'Connected') : t('Wartet auf Daten', 'Waiting for data')}</span>
        <button type="button" className="pult-btn is-quiet" onClick={resetCounters}>{t('Leeren', 'Clear')}</button>
      </div>
      <div className="kit-bar">
        <select aria-label={t('Spiel', 'Game')} value={game} onChange={(e) => setSettings((s) => ({ ...s, game: e.target.value }))}>
          <option value="all">{t('Alle Spiele', 'All games')}</option>
          {games.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <label className="kit-tick">{t('Hoch ab', 'High from')} <Num of={[settings.highMultiplier, (highMultiplier) => setSettings((s) => ({ ...s, highMultiplier }))]} min={1} label={t('Hoher Multiplikator ab', 'High multiplier from')} /> ×</label>
        <label className="kit-tick">{t('Gewinn ab', 'Win from')} <Num of={[settings.highWinUsd, (highWinUsd) => setSettings((s) => ({ ...s, highWinUsd }))]} min={1} label={t('Hoher Gewinn ab Dollar', 'High win from dollars')} /> $</label>
      </div>
      <dl className="kit-facts">
        <Fact label={t('Einsätze', 'Bets')}>{formatCount(stats.total)}</Fact>
        <Fact label="Bonus">{formatCount(stats.bonuses)}</Fact>
        <Fact label={labels.high_multiplier}>{formatCount(stats.highMultiplier)}</Fact>
        <Fact label={labels.high_win}>{formatCount(stats.highWin)}</Fact>
        {stats.best && <Fact label={t('Bester', 'Best')}>{formatTimes(stats.best.multiplier)}<small>{stats.best.game}</small></Fact>}
      </dl>
      {rows.length === 0 ? <p className="kit-empty">{t('Noch kein passender Einsatz', 'No matching bet yet')}</p> : (
        <div className="kit-scroll hunt-list">
          <table className="kit-table">
            <tbody>
              {rows.map((b) => (
                <tr key={b.key}>
                  <td>{b.game}{b.isBonus && <small>Bonus</small>}</td>
                  <td>{fmtAmount(b.amount, b.currency)}</td>
                  <td className={isHighMultiplier(b, thresholds) ? 'pult-net is-up' : undefined}>{b.multiplier != null ? formatTimes(b.multiplier) : '—'}</td>
                  <td>{fmtAmount(b.payout, b.currency)}</td>
                  <td>{formatClock(b.at)}</td>
                  <td>{b.shareId && <button type="button" className="kit-link" title={b.shareId} onClick={() => void navigator.clipboard?.writeText(b.shareId ?? '').catch(() => {})}>{t('ID kopieren', 'Copy ID')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
