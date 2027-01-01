import { memo, useState } from 'react'
import { useT } from '../../../../../i18n/useT'
import { formatClock, formatFine, formatTimes } from '../../../../Pult/pultFormat'
import type { OriginalsBetRow } from '../hooks/useOriginalsSession'
import KenoBetNumbers from '../games/KenoBetNumbers'
import { copyBetIdToClipboard, describeRound, displayBetId, shortenBetId } from './betDisplayUtils'

const SHOWN = 100

/** Zeilen ändern sich nach dem Einsatz kaum noch, deshalb zeichnet jede nur bei eigener Änderung neu. */
const BetLine = memo(function BetLine({ row }: { row: OriginalsBetRow }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const id = displayBetId(row.betId)
  const copy = async () => {
    if (!id || !(await copyBetIdToClipboard(id))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <tr>
      <td>{row.betIndex}</td>
      <td className="is-left">
        {id ? <button type="button" className="kit-link" title={t(`Wett-ID kopieren (${id})`, `Copy bet ID (${id})`)} onClick={() => void copy()}>{copied ? t('Kopiert', 'Copied') : shortenBetId(id, 16)}</button> : '…'}
      </td>
      <td className="is-left">
        {row.kenoDrawn ? <KenoBetNumbers picks={row.kenoPicks} drawn={row.kenoDrawn} /> : describeRound(row) ?? '—'}
      </td>
      <td>{formatFine(row.betSizeUsd)}</td>
      <td>{formatTimes(row.multi)}</td>
      <td>{row.b2bMulti > 1.001 ? formatTimes(row.b2bMulti) : '—'}</td>
      <td className={`pult-net is-${row.roundProfitUsd >= 0 ? 'up' : 'down'}`}>{row.roundProfitUsd > 0 ? '+' : ''}{formatFine(row.roundProfitUsd)}</td>
      <td>{row.timestamp ? formatClock(row.timestamp) : '—'}</td>
    </tr>
  )
})

export default function BetTable({ bets }: { bets: OriginalsBetRow[] }) {
  const t = useT()
  return (
    <section className="kit-panel">
      <div className="kit-head">
        <h2>{t('Einsätze', 'Bets')}{bets.length > SHOWN && <small>{t(`die letzten ${SHOWN}`, `the last ${SHOWN}`)}</small>}</h2>
        <button type="button" className="pult-btn is-quiet" disabled={!bets.length} onClick={() => exportCsv(bets)}>{t('Als CSV speichern', 'Save as CSV')}</button>
      </div>
      {!bets.length ? <p className="kit-note">{t('Noch keine Einsätze.', 'No bets yet.')}</p> : (
        <div className="kit-scroll" style={{ maxHeight: 420 }}>
          <table className="kit-table">
            <thead>
              <tr>
                <th>{t('Nr.', 'No.')}</th>
                <th className="is-left">{t('Wett-ID', 'Bet ID')}</th>
                <th className="is-left">{t('Runde', 'Round')}</th>
                <th>{t('Einsatz ($)', 'Stake ($)')}</th>
                <th>{t('Auszahlung', 'Payout')}</th>
                <th>{t('Kette', 'Chain')}</th>
                <th>{t('Ergebnis ($)', 'Result ($)')}</th>
                <th>{t('Zeit', 'Time')}</th>
              </tr>
            </thead>
            <tbody>{bets.slice(0, SHOWN).map((row) => <BetLine key={row.betIndex} row={row} />)}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function exportCsv(rows: OriginalsBetRow[]): void {
  const cell = (value: unknown) => {
    const text = String(value ?? '')
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines = [...rows].reverse().map((r) => [
    r.betIndex, r.game, r.betId, r.betSizeUsd.toFixed(6), r.payoutUsd.toFixed(6), r.roundProfitUsd.toFixed(6), r.multi.toFixed(4), r.b2bMulti.toFixed(4), r.win ? 1 : 0,
    r.timestamp ? new Date(r.timestamp).toISOString() : '', r.diceResult ?? r.limboResult ?? '', r.diceTarget ?? r.limboTarget ?? '', r.kenoPicks?.join(' '), r.kenoDrawn?.join(' '), r.hiloCards,
  ].map(cell).join(','))
  const head = 'No,Game,Bet ID,Stake USD,Payout USD,Result USD,Multiplier,Chain,Win,Time,Result,Target,Picks,Drawn,Cards'
  const url = URL.createObjectURL(new Blob([[head, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `originals-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
