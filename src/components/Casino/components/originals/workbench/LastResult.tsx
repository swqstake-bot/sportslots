import { useT } from '../../../../../i18n/useT'
import { formatFine, formatFineUsd, formatTimes } from '../../../../Pult/pultFormat'
import type { OriginalsBetRow } from '../hooks/useOriginalsSession'
import KenoBetNumbers from '../games/KenoBetNumbers'
import { describeRound } from './betDisplayUtils'

/** Letzte Runde groß, damit man sie aus dem Augenwinkel liest. */
export default function LastResult({ row }: { row?: OriginalsBetRow }) {
  const t = useT()
  if (!row) return null
  const big = row.diceResult != null ? formatFine(row.diceResult) : formatTimes(row.limboResult ?? row.multi)
  const detail = describeRound(row, true)
  return (
    <div className={`kit-last is-${row.roundProfitUsd >= 0 ? 'up' : 'down'}`}>
      <strong>{big}</strong>
      <div>
        <span>{t(`Einsatz ${formatFineUsd(row.betSizeUsd)}, Ergebnis `, `Stake ${formatFineUsd(row.betSizeUsd)}, result `)}<b>{formatFineUsd(row.roundProfitUsd, true)}</b></span>
        {row.kenoDrawn ? <KenoBetNumbers picks={row.kenoPicks} drawn={row.kenoDrawn} /> : detail && <small>{detail}</small>}
      </div>
    </div>
  )
}
