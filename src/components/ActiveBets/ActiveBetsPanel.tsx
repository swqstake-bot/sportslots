import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StakeApi } from '../../api/client'
import { Queries } from '../../api/queries'
import { useBetHistory } from '../../hooks/useBetHistory'
import { processSingleBet, useCashoutOffers } from '../../hooks/useCashoutOffers'
import { rankActiveBetsByCashoutUsd, useTopActiveBetsCashout } from '../../hooks/useTopActiveBetsCashout'
import { useT } from '../../i18n/useT'
import { finishedBetBucket, getCashoutValue, getEffectiveOdds, getOpenLegsCount, resolveCashoutMultiplierForBet } from '../../services/cashoutService'
import { useFairValueStore } from '../../services/fairValueService'
import { useUiStore } from '../../store/uiStore'
import { useUserStore, type SportBet } from '../../store/userStore'
import { collectSportBetShareIds, joinSportBetShareIds } from '../../utils/stakeSportsUrl'
import { Segment } from '../Pult/kit'
import { formatCount, formatPercent, formatTimes, formatWhen } from '../Pult/pultFormat'
import { AutoCashoutControls } from './AutoCashoutControls'
import { AUTO_CASHOUT_EVENT } from './AutoCashoutManager'
import { BetSlip } from './BetSlip'
import { canCashOut, isLiveBet, moneyText, usdOf } from './betText'

type View = 'active' | 'top' | 'finished'
type SortBy = 'date' | 'stake' | 'odds' | 'legs' | 'cashout'

const TOP = 15
/** So viele Zeilen stehen sofort da; bei Hunderten alten Scheinen wird die Seite sonst träge. */
const PAGE = 60

/** Offene und fertige Scheine mit Auszahlung. */
export function ActiveBetsPanel({ initialPreviewBetId = null }: { initialPreviewBetId?: string | null }) {
  const t = useT()
  const user = useUserStore((s) => s.user)
  const showToast = useUiStore((s) => s.showToast)
  const clearOpenBet = useUiStore((s) => s.closeActiveBetsModal)
  const refreshOffers = useRef<(source: SportBet[]) => void>(() => {})
  const { activeBets, setActiveBets, finishedBets, savedWonCount, finishedError, isLoadingActive, isLoadingFinished, usdRates, fetchActiveBets, fetchFinishedBets } = useBetHistory({
    userId: user?.id,
    userName: user?.name,
    refreshIntervalMs: 0,
    onActiveFetched: (bets) => setTimeout(() => refreshOffers.current(bets), 400),
  })
  const { refreshCashoutOffers } = useCashoutOffers({ activeBets, setActiveBets, enabled: true })
  useEffect(() => { refreshOffers.current = refreshCashoutOffers }, [refreshCashoutOffers])

  const [view, setView] = useState<View>('active')
  const [sort, setSort] = useState<{ by: SortBy; up: boolean }>({ by: 'date', up: false })
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [openId, setOpenId] = useState<string | null>(initialPreviewBetId)
  const [limit, setLimit] = useState(PAGE)
  const [cashing, setCashing] = useState<ReadonlySet<string>>(new Set())

  useTopActiveBetsCashout({ usdRates, enabled: view === 'top' && activeBets.length > 0, topN: TOP })

  // Die automatische Auszahlung läuft auch im Hintergrund; ausgezahlte Scheine verschwinden hier sofort.
  useEffect(() => {
    const onAuto = (event: Event) => {
      const id = (event as CustomEvent<{ betId?: string }>).detail?.betId
      if (id) setActiveBets((old) => old.filter((bet) => bet.id !== id))
    }
    window.addEventListener(AUTO_CASHOUT_EVENT, onAuto)
    return () => window.removeEventListener(AUTO_CASHOUT_EVENT, onAuto)
  }, [setActiveBets])

  const rows = useMemo(() => {
    if (view === 'top') return rankActiveBetsByCashoutUsd(activeBets, usdRates).slice(0, TOP)
    const value = (bet: SportBet): number => {
      if (sort.by === 'stake') return usdOf(bet.amount, bet.currency, usdRates) ?? 0
      if (sort.by === 'odds') return getEffectiveOdds(bet)
      if (sort.by === 'legs') return getOpenLegsCount(bet)
      if (sort.by === 'cashout') return usdOf(view === 'finished' ? bet.payout : getCashoutValue(bet), bet.currency, usdRates) ?? 0
      return new Date(bet.createdAt).getTime()
    }
    const list = [...new Map((view === 'finished' ? finishedBets : activeBets).map((bet) => [bet.id, bet])).values()].map((bet) => ({ bet, value: value(bet) }))
    return list.sort((a, b) => (sort.up ? a.value - b.value : b.value - a.value)).map(({ bet }) => bet)
  }, [view, activeBets, finishedBets, sort, usdRates])

  const groups = useMemo(() => {
    const of = (title: string, test: (bet: SportBet) => boolean) => ({ title, bets: rows.filter(test) })
    if (view === 'top') return [{ title: '', bets: rows }]
    const all = view === 'active'
      ? [of('Live', isLiveBet), of(t('Vor dem Anstoß', 'Before kickoff'), (bet) => !isLiveBet(bet))]
      : [
          of(t('Gewonnen', 'Won'), (bet) => finishedBetBucket(bet) === 'won'),
          of(t('Ausgezahlt', 'Cashed out'), (bet) => finishedBetBucket(bet) === 'cashout'),
          of(t('Verloren', 'Lost'), (bet) => finishedBetBucket(bet) === 'lost'),
          of(t('Storniert', 'Void'), (bet) => finishedBetBucket(bet) === 'void'),
        ]
    return all.filter((group) => group.bets.length > 0)
  }, [rows, view, t])

  const openBet = openId ? activeBets.find((bet) => bet.id === openId) ?? finishedBets.find((bet) => bet.id === openId) ?? null : null
  const close = useCallback(() => {
    setOpenId(null)
    clearOpenBet()
  }, [clearOpenBet])

  const show = async (bet: SportBet) => {
    if (openId === bet.id) return close()
    setOpenId(bet.id)
    if (bet.status !== 'active') return
    const fresh = await processSingleBet(bet)
    setActiveBets((old) => old.map((entry) => (entry.id === fresh.id ? fresh : entry)))
  }

  const cashOut = async (bet: SportBet): Promise<boolean> => {
    const multiplier = resolveCashoutMultiplierForBet(bet)
    if (multiplier <= 0) return false
    setCashing((old) => new Set(old).add(bet.id))
    try {
      const result = await StakeApi.mutate(Queries.CashoutSportBet, { betId: bet.id, multiplier })
      if (!result.data?.cashoutSportBet) throw new Error(result.errors?.[0]?.message || t('keine Bestätigung von Stake', 'no confirmation from Stake'))
      setActiveBets((old) => old.filter((entry) => entry.id !== bet.id))
      if (openId === bet.id) close()
      return true
    } catch (error) {
      showToast(`${t('Nicht ausgezahlt', 'Not cashed out')}: ${error instanceof Error ? error.message : error}`, 'error')
      return false
    } finally {
      setCashing((old) => new Set([...old].filter((id) => id !== bet.id)))
    }
  }

  const cashOutOne = async (bet: SportBet) => {
    if (await cashOut(bet)) showToast(t(`${moneyText(getCashoutValue(bet), bet.currency, usdRates)} ausgezahlt`, `Cashed out ${moneyText(getCashoutValue(bet), bet.currency, usdRates)}`), 'success')
  }

  const chosen = rows.filter((bet) => picked.has(bet.id))
  const payable = chosen.filter(canCashOut)
  const payableUsd = payable.reduce((sum, bet) => sum + (usdOf(getCashoutValue(bet), bet.currency, usdRates) ?? 0), 0)

  const cashOutChosen = async () => {
    if (!window.confirm(t(`${payable.length} Scheine für zusammen ${moneyText(payableUsd, 'usd', {})} auszahlen?`, `Cash out ${payable.length} slips for ${moneyText(payableUsd, 'usd', {})} in total?`))) return
    let done = 0
    for (const bet of payable) {
      if (await cashOut(bet)) done += 1
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    setPicked(new Set())
    if (done > 0) showToast(t(`${done} Scheine ausgezahlt`, `${done} slips cashed out`), 'success')
  }

  const copyIds = async (bets: SportBet[]) => {
    const ids = collectSportBetShareIds(bets)
    if (ids.length === 0) return showToast(t('Diese Scheine haben noch keine Nummer.', 'These slips have no number yet.'), 'info')
    try {
      await navigator.clipboard.writeText(joinSportBetShareIds(ids))
      showToast(ids.length === 1 ? t('Nummer kopiert', 'Number copied') : t(`${ids.length} Nummern kopiert`, `${ids.length} numbers copied`), 'success')
    } catch {
      showToast(t('Die Zwischenablage ist gesperrt.', 'The clipboard is blocked.'), 'error')
    }
  }

  const change = (next: View) => {
    if ((next === 'finished') !== (view === 'finished')) close()
    setView(next)
    setPicked(new Set())
    setLimit(PAGE)
  }
  const toggle = (id: string) => setPicked((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const loading = view === 'finished' ? isLoadingFinished : isLoadingActive
  const head = (by: SortBy, label: string) => (
    <th aria-sort={view !== 'top' && sort.by === by ? (sort.up ? 'ascending' : 'descending') : undefined}>
      {view === 'top' ? label : <button type="button" onClick={() => setSort((old) => ({ by, up: old.by === by && !old.up }))}>{label}{sort.by === by && (sort.up ? ' ↑' : ' ↓')}</button>}
    </th>
  )
  let left = limit

  return (
    <div className="kit kit-split slips">
      <div className="kit-main">
        <section className="kit-panel">
          <div className="kit-head">
            <Segment of={[view, change]} label={t('Scheine', 'Slips')} options={[['active', `${t('Offen', 'Open')} (${formatCount(activeBets.length)})`], ['top', t(`Höchste ${TOP}`, `Top ${TOP}`)], ['finished', `${t('Fertig', 'Settled')} (${formatCount(finishedBets.length)})`]]} />
            <button type="button" className="pult-btn" disabled={loading} onClick={() => void (view === 'finished' ? fetchFinishedBets() : fetchActiveBets())}>{loading ? t('Lädt…', 'Loading…') : t('Neu laden', 'Reload')}</button>
          </div>
          {view === 'finished' && finishedError && <p className="kit-alert" role="status">{finishedError}</p>}
          {rows.length > 0 && (
            <div className="kit-bar">
              {view === 'top' && chosen.length === 0 && <button type="button" className="pult-btn" onClick={() => void copyIds(rows)}>{t('Alle Nummern kopieren', 'Copy all numbers')}</button>}
              {chosen.length > 0 && <button type="button" className="pult-btn" onClick={() => void copyIds(chosen)}>{t(`${chosen.length} Nummern kopieren`, `Copy ${chosen.length} numbers`)}</button>}
              {payable.length > 0 && <button type="button" className="pult-btn is-primary" disabled={cashing.size > 0} onClick={() => void cashOutChosen()}>{t(`${payable.length} auszahlen, ${moneyText(payableUsd, 'usd', {})}`, `Cash out ${payable.length}, ${moneyText(payableUsd, 'usd', {})}`)}</button>}
            </div>
          )}
          {rows.length === 0 ? (
            <p className="kit-empty">{loading ? t('Scheine werden geladen…', 'Loading slips…') : view === 'finished' ? t('Noch kein abgerechneter Schein.', 'No settled slip yet.') : t('Kein offener Schein. AutoBet und Kopieren setzen neue.', 'No open slip. AutoBet and Copy place new ones.')}</p>
          ) : (
            <div className="kit-scroll">
              <table className={`kit-table ${view === 'finished' ? '' : 'is-open'}`}>
                <thead>
                  <tr>
                    <th><input type="checkbox" aria-label={t('Alle auswählen', 'Select all')} checked={chosen.length === rows.length} onChange={(event) => setPicked(new Set(event.target.checked ? rows.map((bet) => bet.id) : []))} /></th>
                    {head('date', t('Spiel', 'Event'))}{head('stake', t('Einsatz', 'Stake'))}{head('odds', t('Quote', 'Odds'))}{head('legs', view === 'finished' ? t('Tipps', 'Legs') : t('Tipps offen', 'Legs open'))}{head('cashout', view === 'finished' ? t('Zurück', 'Returned') : t('Auszahlung', 'Cash-out'))}
                    {view !== 'finished' && <th aria-label={t('Auszahlen', 'Cash out')} />}
                  </tr>
                </thead>
                {groups.map((group) => {
                  const shown = group.bets.slice(0, Math.max(0, left))
                  left -= shown.length
                  if (shown.length === 0) return null
                  return (
                    <tbody key={group.title}>
                      {group.title && <tr className="slip-group"><th colSpan={7}>{group.title} ({formatCount(group.bets.length)})</th></tr>}
                      {shown.map((bet) => <SlipRow key={bet.id} bet={bet} rates={usdRates} finished={view === 'finished'} open={bet.id === openId} picked={picked.has(bet.id)} busy={cashing.has(bet.id)} onPick={toggle} onShow={show} onCashOut={cashOutOne} />)}
                    </tbody>
                  )
                })}
              </table>
            </div>
          )}
          {rows.length > limit && <button type="button" className="pult-btn is-quiet" onClick={() => setLimit((old) => old + 200)}>{t(`Weitere ${formatCount(Math.min(200, rows.length - limit))} zeigen`, `Show ${formatCount(Math.min(200, rows.length - limit))} more`)}</button>}
          {view === 'finished' && savedWonCount > 0 && <p className="kit-note">{t(`${formatCount(savedWonCount)} gewonnene Scheine sind auf diesem Rechner gesichert.`, `${formatCount(savedWonCount)} won slips are saved on this computer.`)}</p>}
        </section>
      </div>

      <div className="kit-side slip-side">
        {openBet && <BetSlip key={openBet.id} bet={openBet} rates={usdRates} busy={cashing.has(openBet.id)} onClose={close} onCashOut={cashOutOne} onCopy={(bet) => void copyIds([bet])} />}
        <AutoCashoutControls />
      </div>
    </div>
  )
}

function SlipRow({ bet, rates, finished, open, picked, busy, onPick, onShow, onCashOut }: {
  bet: SportBet
  rates: Record<string, number>
  finished: boolean
  open: boolean
  picked: boolean
  busy: boolean
  onPick: (id: string) => void
  onShow: (bet: SportBet) => void
  onCashOut: (bet: SportBet) => void
}) {
  const t = useT()
  const fairPct = useFairValueStore((s) => s.byBet[bet.id]?.pctOfFair ?? null)
  const legs = bet.outcomes ?? []
  const first = legs[0]
  const name = first?.fixture?.name ?? t('Schein', 'Slip')
  const back = finished ? Number(bet.payout) || 0 : bet.cashoutDisabled ? 0 : getCashoutValue(bet)
  const odds = getEffectiveOdds(bet)
  const when = bet.createdAt ? formatWhen(Date.parse(bet.createdAt)) : ''
  return (
    <tr className={open ? 'is-live' : undefined}>
      <td><input type="checkbox" checked={picked} aria-label={t(`${name} auswählen`, `Select ${name}`)} onChange={() => onPick(bet.id)} /></td>
      <td><button type="button" className="slip-name" aria-expanded={open} onClick={() => onShow(bet)}><strong>{name}{legs.length > 1 && ` +${legs.length - 1}`}</strong><small>{[legs.length === 1 && first?.outcome?.name, when].filter(Boolean).join(', ')}</small></button></td>
      <td>{moneyText(bet.amount, bet.currency, rates)}</td>
      <td>{odds > 0 ? formatTimes(odds) : '—'}</td>
      <td>{legs.length === 0 ? '—' : finished ? legs.length : `${getOpenLegsCount(bet)}/${legs.length}`}</td>
      <td>{back > 0 ? moneyText(back, bet.currency, rates) : '—'}{!finished && back > 0 && fairPct != null && <small>{t(`${formatPercent(Math.round(fairPct))} des fairen Werts`, `${formatPercent(Math.round(fairPct))} of fair value`)}</small>}</td>
      {!finished && <td>{canCashOut(bet) && <button type="button" className="pult-btn" disabled={busy} onClick={() => onCashOut(bet)}>{busy ? '…' : t('Auszahlen', 'Cash out')}</button>}</td>}
    </tr>
  )
}
