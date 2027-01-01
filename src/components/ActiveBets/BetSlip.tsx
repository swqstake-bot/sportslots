import { useEffect, useState } from 'react'
import { useT } from '../../i18n/useT'
import { getCashoutValue, getEffectiveOdds, getOpenLegsCount } from '../../services/cashoutService'
import { computeBetFairValue, type BetFairValue } from '../../services/fairValueService'
import type { SportBet } from '../../store/userStore'
import { marketKeywordHaystack, normalizeMatchText } from '../../utils/marketKeywordFilter'
import { formatSportBetShareIdForCopy } from '../../utils/stakeSportsUrl'
import { AiSlipNewsCheck } from '../AI/AiSlipNewsCheck'
import { Fact } from '../Pult/kit'
import { formatPercent, formatTimes } from '../Pult/pultFormat'
import { canCashOut, isLiveFixture, isOpenBet, legState, moneyText, statusText } from './betText'

/** Ein Schein mit allen Tipps. */
export function BetSlip({ bet, rates, busy, onClose, onCashOut, onCopy }: {
  bet: SportBet
  rates: Record<string, number>
  busy: boolean
  onClose: () => void
  onCashOut: (bet: SportBet) => void
  onCopy: (bet: SportBet) => void
}) {
  const t = useT()
  const [search, setSearch] = useState('')
  const [fair, setFair] = useState<BetFairValue | null | 'failed'>(null)
  const payable = canCashOut(bet)
  const offer = getCashoutValue(bet)
  const odds = getEffectiveOdds(bet)
  const legs = bet.outcomes ?? []
  const openLegs = getOpenLegsCount(bet)
  const number = formatSportBetShareIdForCopy(bet.bet?.iid || bet.iid)

  useEffect(() => {
    if (!payable) return
    let gone = false
    computeBetFairValue(bet, offer).then((value) => { if (!gone) setFair(value) }, () => { if (!gone) setFair('failed') })
    return () => { gone = true }
  }, [bet, payable, offer])
  const value = fair && fair !== 'failed' && payable ? fair : null

  const words = normalizeMatchText(search).match(/[\p{L}\p{N}]+/gu) ?? []
  const shown = legs.filter((leg) => {
    const text = marketKeywordHaystack([leg?.fixture?.name, leg?.outcome?.name, leg?.market?.name])
    return words.every((word) => text.includes(word))
  })
  const back = isOpenBet(bet) ? Number(bet.payout) || bet.amount * odds : Number(bet.payout) || 0
  const states = { won: t('gewonnen', 'won'), lost: t('verloren', 'lost'), void: t('storniert', 'void'), open: '' }

  return (
    <section className="kit-panel slip">
      <div className="kit-head">
        <h2>{legs.length === 1 ? legs[0]?.fixture?.name : t(`Schein mit ${legs.length} Tipps`, `Slip with ${legs.length} legs`)}<small>{statusText(bet)}</small></h2>
        <button type="button" className="pult-icon-btn" aria-label={t('Schein schließen', 'Close slip')} onClick={onClose}>✕</button>
      </div>
      <dl className="kit-facts">
        <Fact label={t('Einsatz', 'Stake')}>{moneyText(bet.amount, bet.currency, rates)}</Fact>
        <Fact label={isOpenBet(bet) ? t('Möglicher Gewinn', 'Possible return') : t('Zurück', 'Returned')}>{moneyText(back, bet.currency, rates)}</Fact>
        <Fact label={t('Quote', 'Odds')}>{odds > 0 ? formatTimes(odds) : '—'}</Fact>
        {openLegs > 0 && <Fact label={t('Tipps offen', 'Legs open')}>{openLegs}/{legs.length}</Fact>}
      </dl>
      {payable && (
        <>
          <div className="kit-go"><button type="button" className="pult-btn is-primary" disabled={busy} onClick={() => onCashOut(bet)}>{busy ? t('Wird ausgezahlt…', 'Cashing out…') : t(`${moneyText(offer, bet.currency, rates)} auszahlen`, `Cash out ${moneyText(offer, bet.currency, rates)}`)}</button></div>
          <p className="kit-note" title={t('Möglicher Gewinn mal Gewinnchance der offenen Tipps, ohne die Marge von Stake', 'Possible return times the win chance of the open legs, without Stake’s margin')}>
            {value?.fairValue != null
              ? t(`Fairer Wert ${moneyText(value.fairValue, bet.currency, rates)}, das Angebot liegt bei ${formatPercent(Math.round(value.pctOfFair ?? 0))} davon${value.estimated ? ' (Marge geschätzt)' : ''}.`, `Fair value ${moneyText(value.fairValue, bet.currency, rates)}, the offer is ${formatPercent(Math.round(value.pctOfFair ?? 0))} of it${value.estimated ? ' (margin estimated)' : ''}.`)
              : fair ? t('Der faire Wert lässt sich nicht berechnen, weil eine aktuelle Quote fehlt.', 'The fair value cannot be calculated because a current price is missing.') : t('Fairer Wert wird berechnet…', 'Calculating fair value…')}
          </p>
        </>
      )}
      {legs.length > 6 && <input type="search" value={search} aria-label={t('Im Schein suchen', 'Search this slip')} placeholder={t('Im Schein suchen', 'Search this slip')} onChange={(event) => setSearch(event.target.value)} />}
      <ul className="slip-legs">
        {shown.map((leg, index) => {
          const state = legState(leg)
          const chance = state === 'open' ? value?.legProbabilities[legs.indexOf(leg)] : null
          const status = leg?.fixture?.eventStatus
          return (
            <li key={leg?.id ?? index} className={`is-${state}`}>
              <strong>{leg?.outcome?.name ?? '—'}</strong>
              <span>{formatTimes(leg?.odds ?? leg?.outcome?.odds ?? 0)}</span>
              <small>{[leg?.market?.name, legs.length > 1 && leg?.fixture?.name].filter(Boolean).join(', ')}</small>
              <small>{states[state] || (chance != null && t(`Chance ${formatPercent(Math.round(chance * 100))}`, `${formatPercent(Math.round(chance * 100))} chance`))}</small>
              {status && isLiveFixture(leg.fixture) && <small className="slip-score">{[`${status.homeScore ?? 0}:${status.awayScore ?? 0}`, status.clock?.matchTime].filter(Boolean).join(', ')}</small>}
            </li>
          )
        })}
      </ul>
      {words.length > 0 && shown.length === 0 && <p className="kit-note">{t('Kein Tipp passt zur Suche.', 'No leg matches the search.')}</p>}
      {isOpenBet(bet) && <AiSlipNewsCheck bet={bet} />}
      {number && <button type="button" className="pult-btn is-quiet" onClick={() => onCopy(bet)}>{t(`Nummer ${number} kopieren`, `Copy number ${number}`)}</button>}
    </section>
  )
}
