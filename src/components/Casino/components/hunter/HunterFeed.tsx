import { useEffect, useMemo, useState } from 'react'
import { SESSION_ONLY_HUB } from '../../../../config/sessionData'
import { useT } from '../../../../i18n/useT'
import { formatClock, formatTimes } from '../../../Pult/pultFormat'
import { useSampled } from '../../../Pult/useSampled'
import { subscribeChallengeHubBetFeed } from '../../utils/challengeHubLiveFeed'
import { formatAmount } from '../../utils/formatAmount'
import { clearTopEntries, dedupeTopEntries, deriveTopSlots, deriveTopWins, mergeTopEntries, parseStoredTopEntries, persistTopEntries, type TopEntry } from '../../utils/topDomain'
import { useChallengeHubRecentBets } from '../challengeHub/ChallengeHubBetListContext'

type View = 'spins' | 'multis' | 'wins' | 'slots'
const ROWS = 40

const amount = (value: unknown, currency: unknown) => `${formatAmount(Number(value) || 0, String(currency || 'usd'))} ${String(currency || '').toUpperCase()}`

/** Letzte Spins der Jagd und die besten Treffer. */
export function HunterFeed() {
  const t = useT()
  const [view, setView] = useState<View>('spins')
  const spins = useSampled(useChallengeHubRecentBets(), 500)
  const [top, setTop] = useState<TopEntry[]>(() => (SESSION_ONLY_HUB ? [] : dedupeTopEntries(parseStoredTopEntries())))

  useEffect(
    () =>
      subscribeChallengeHubBetFeed((entry) => {
        if (entry?.hubSettlement !== 'pending' || entry?.shareIid) setTop((prev) => mergeTopEntries(prev, [entry]))
      }),
    []
  )
  useEffect(() => {
    if (!SESSION_ONLY_HUB) persistTopEntries(top)
  }, [top])

  const best = useMemo(() => {
    if (view === 'slots') {
      return deriveTopSlots(top, ROWS).map((row) => ({ key: row.slotName, name: row.slotName, multi: row.bestMulti, win: amount(row.bestWinAmount, row.currencyCode), id: '' }))
    }
    const rows = view === 'wins' ? deriveTopWins(top, ROWS) : top.slice(0, ROWS)
    return rows.map((row) => ({ key: row.key, name: row.slotName, multi: row.multiplier, win: amount(row.winAmount, row.currencyCode), id: row.shareId }))
  }, [top, view])
  const views: Array<[View, string]> = [['spins', t('Letzte Spins', 'Latest spins')], ['multis', t('Beste Multiplikatoren', 'Best multipliers')], ['wins', t('Größte Gewinne', 'Biggest wins')], ['slots', t('Beste Slots', 'Best slots')]]

  return (
    <>
      <div className="kit-head">
        <div className="kit-segment">
          {views.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
        </div>
        {view !== 'spins' && top.length > 0 && <button type="button" className="pult-btn is-quiet" onClick={() => { setTop([]); clearTopEntries() }}>{t('Leeren', 'Clear')}</button>}
      </div>
      <div className="kit-scroll hunt-list">
        {view === 'spins' ? (
          spins.length === 0 ? <p className="kit-empty">{t('Noch kein Spin', 'No spin yet')}</p> : (
            <table className="kit-table">
              <thead><tr><th>Slot</th><th>{t('Einsatz', 'Stake')}</th><th>{t('Gewinn', 'Win')}</th><th>{t('Multiplikator', 'Multiplier')}</th><th>{t('Uhrzeit', 'Time')}</th></tr></thead>
              <tbody>
                {spins.slice(0, ROWS).map((spin) => {
                  const open = spin.hubSettlement === 'pending'
                  const stake = Number(spin.betAmount) || 0
                  const win = Number(spin.winAmount) || 0
                  return (
                    <tr key={String(spin.id)}>
                      <td>{spin.slotName || spin.slotSlug}</td>
                      <td>{amount(stake, spin.currencyCode)}</td>
                      <td>{open ? '…' : amount(win, spin.currencyCode)}</td>
                      <td>{open || !stake ? '…' : formatTimes(win / stake)}</td>
                      <td>{formatClock(spin.addedAt)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )
        ) : best.length === 0 ? <p className="kit-empty">{t('Noch kein Treffer', 'No hit yet')}</p> : (
          <table className="kit-table">
            <thead><tr><th>Slot</th><th>{t('Multiplikator', 'Multiplier')}</th><th>{t('Gewinn', 'Win')}</th>{view !== 'slots' && <th>{t('Bet-ID', 'Bet ID')}</th>}</tr></thead>
            <tbody>
              {best.map((row) => (
                <tr key={row.key}>
                  <td>{row.name}</td>
                  <td>{formatTimes(row.multi)}</td>
                  <td>{row.win}</td>
                  {view !== 'slots' && <td>{row.id ? <button type="button" className="kit-link" title={row.id} onClick={() => void navigator.clipboard?.writeText(row.id).catch(() => {})}>{t('Kopieren', 'Copy')}</button> : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
