import { useMemo } from 'react'
import { formatCount, formatMulti, formatNet, formatPercent, formatUsd, netTone } from '../../../Pult/pultFormat'
import { Chart, Fact } from '../../../Pult/kit'
import { entryUsdMajors } from '../../utils/casinoStatsEngine'
import { useT, type Translate } from '../../../../i18n/useT'
import { hasFoundBonus, type HuntSlotState } from './huntState'

interface OpeningEntry { slotSlug: string; status?: string; payoutMinor?: number; multiplier?: number }

interface HuntResultsProps {
  rows: Array<{ slug: string; name: string; state: HuntSlotState }>
  running: boolean
  bets: any[]
  rates: Record<string, number>
  balance: string | null
  missingRate: string | null
  hasBonus: Set<string>
  opened: Set<string>
  openings: Record<string, OpeningEntry>
  toUsd: (minor: number) => number
  onToggleHasBonus: (slug: string) => void
}

function stateText(t: Translate, state: HuntSlotState): string {
  if (state.status === 'waiting') return t('Wartet', 'Waiting')
  if (state.status === 'spinning') return t('Läuft', 'Running')
  if (state.status === 'stopped') return t('Gestoppt', 'Stopped')
  if (hasFoundBonus(state)) {
    if (state.bonusWin == null) return t('Multiplikator erreicht', 'Multiplier reached')
    return state.scatterCount ? `Bonus, ${state.scatterCount} Scatter` : 'Bonus'
  }
  if (state.error) return state.error
  if (state.note) return state.note
  if (state.stoppedLoss) return t('Verlustgrenze erreicht', 'Loss limit reached')
  if (state.balanceEmpty) return t('Guthaben reicht nicht', 'Balance too low')
  if (state.skipped) return t('Spin-Grenze erreicht', 'Spin limit reached')
  return t('Fertig', 'Done')
}

/** Verlauf einer Jagd: eine Zeile je Slot, Summen und das Ergebnis über alle Spins. */
export function HuntResults({ rows, running, bets, rates, balance, missingRate, hasBonus, opened, openings, toUsd, onToggleHasBonus }: HuntResultsProps) {
  const t = useT()
  const { perSlot, wagered, won, line } = useMemo(() => {
    const perSlot = new Map<string, { wagered: number; won: number; best: number }>()
    const line = [0]
    let wagered = 0
    let won = 0
    for (const bet of bets) {
      const { betUsd, winUsd } = entryUsdMajors(bet, rates)
      wagered += betUsd
      won += winUsd
      line.push(won - wagered)
      const slot = perSlot.get(bet.slotSlug) ?? { wagered: 0, won: 0, best: 0 }
      slot.wagered += betUsd
      slot.won += winUsd
      if (bet.betAmount > 0) slot.best = Math.max(slot.best, (bet.winAmount || 0) / bet.betAmount)
      perSlot.set(bet.slotSlug, slot)
    }
    return { perSlot, wagered, won, line }
  }, [bets, rates])

  const found = rows.filter((row) => hasFoundBonus(row.state)).length
  const finished = rows.filter((row) => row.state.status === 'done').length
  const spins = rows.reduce((sum, row) => sum + (row.state.spins || 0), 0)

  return (
    <section className="kit-panel" aria-label={t('Verlauf', 'Progress')}>
      <div className="kit-head">
        <h2>
          {running ? t('Jagd läuft', 'Hunt running') : finished === rows.length ? t('Jagd fertig', 'Hunt finished') : t('Jagd gestoppt', 'Hunt stopped')}
          <small>{t(`${finished} von ${rows.length} Slots fertig`, `${finished} of ${rows.length} slots finished`)}</small>
        </h2>
      </div>
      {missingRate && <p className="kit-alert is-soft">{missingRate}</p>}
      <dl className="kit-facts">
        <Fact label={t('Ergebnis', 'Result')} tone={netTone(won - wagered)}>{formatNet(won - wagered)}</Fact>
        <Fact label={t('Boni gefunden', 'Bonuses found')}>{formatCount(found)}</Fact>
        <Fact label="Spins">{formatCount(spins)}</Fact>
        <Fact label={t('Spins je Bonus', 'Spins per bonus')}>{found ? formatCount(spins / found) : '–'}</Fact>
        <Fact label={t('Umsatz', 'Wagered')}>{formatUsd(wagered)}</Fact>
        <Fact label={t('Auszahlung', 'Payout')}>{wagered > 0 ? formatPercent((won / wagered) * 100) : '–'}</Fact>
        <Fact label={t('Guthaben', 'Balance')}>{balance ?? '–'}</Fact>
      </dl>
      <Chart values={line} label={t('Ergebnis über alle Spins', 'Result over all spins')} />
      <div className="kit-scroll" style={{ marginTop: 14, maxHeight: 460 }}>
        <table className="kit-table">
          <thead>
            <tr>
              <th>Slot</th>
              <th>Spins</th>
              <th>{t('Umsatz', 'Wagered')}</th>
              <th>{t('Ergebnis', 'Result')}</th>
              <th>{t('Bester Spin', 'Best spin')}</th>
              <th title={t('Die nächste Jagd überspringt markierte Slots', 'The next hunt skips marked slots')}>{t('hat Bonus', 'has bonus')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ slug, name, state }) => {
              const sums = perSlot.get(slug)
              const net = sums ? sums.won - sums.wagered : 0
              const opening = openings[slug]
              const paid = opening?.status === 'resolved' && Number(opening.payoutMinor) > 0
              return (
                <tr key={slug} className={state.status === 'spinning' ? 'is-live' : undefined}>
                  <td>
                    {name}
                    <small>
                      {paid ? t(`Geöffnet: ${formatUsd(toUsd(Number(opening.payoutMinor)))}, ${formatMulti(Number(opening.multiplier) || 0)}`, `Opened: ${formatUsd(toUsd(Number(opening.payoutMinor)))}, ${formatMulti(Number(opening.multiplier) || 0)}`)
                        : opening ? t('Geöffnet, Auszahlung noch offen', 'Opened, payout pending')
                        : opened.has(slug) ? t('Gezogen', 'Drawn')
                        : stateText(t, state)}
                    </small>
                  </td>
                  <td>{formatCount(state.spins || 0)}</td>
                  <td>{formatUsd(sums?.wagered ?? 0)}</td>
                  <td><span className={`pult-net is-${netTone(net)}`}>{formatNet(net)}</span></td>
                  <td>{sums?.best ? formatMulti(sums.best) : '–'}</td>
                  <td><input type="checkbox" aria-label={t(`${name} hat Bonus`, `${name} has bonus`)} checked={hasBonus.has(slug)} disabled={running} onChange={() => onToggleHasBonus(slug)} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {bets.length > 0 && (
        <details style={{ marginTop: 14 }}>
          <summary>{t('Letzte Spins', 'Latest spins')}</summary>
          <ul className="pult-hits">
            {bets.slice(-30).reverse().map((bet) => {
              const { betUsd, winUsd } = entryUsdMajors(bet, rates)
              return (
                <li key={bet.id}>
                  <strong>{bet.stoppedBonus ? 'Bonus' : formatMulti(bet.betAmount > 0 ? (bet.winAmount || 0) / bet.betAmount : 0)}</strong>
                  <span>{bet.slotName}</span>
                  <span style={{ flex: 'none' }}>{formatUsd(betUsd)}{!bet.stoppedBonus && ` → ${formatUsd(winUsd)}`}</span>
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </section>
  )
}
