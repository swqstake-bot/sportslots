import { getT } from '../../../../../i18n/useT'
import { formatFine, formatTimes } from '../../../../Pult/pultFormat'
import type { OriginalsBetRow } from '../hooks/useOriginalsSession'
import { isScriptDisplayableBetShareId } from '../scriptEngine/scriptHouseBetIdBridge'

export function formatBetUsd(n: number): string {
  if (!Number.isFinite(n)) return '—'
  if (n !== 0 && Math.abs(n) < 0.1) return n.toFixed(4)
  return n.toFixed(2)
}

export function shortenBetId(id: string, max = 14): string {
  if (id.length <= max) return id
  return `${id.slice(0, max)}…`
}

export function displayBetId(id: string | null | undefined): string | null {
  if (!id || !isScriptDisplayableBetShareId(id)) return null
  return id
}

export async function copyBetIdToClipboard(id: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(id)
    return true
  } catch {
    return false
  }
}

/** Was in der Runde passiert ist, in einer Zeile. `short` lässt die Zahl weg, die schon groß daneben steht. */
export function describeRound(row: OriginalsBetRow, short = false): string | null {
  const t = getT()
  const rolled = row.diceResult != null ? formatFine(row.diceResult) : row.limboResult != null ? formatTimes(row.limboResult) : null
  if (rolled) {
    const goal = row.diceResult != null ? formatFine(row.diceTarget ?? 0) : formatTimes(row.limboTarget ?? 0)
    return short ? t(`Ziel ${goal}`, `Target ${goal}`) : t(`${rolled}, Ziel ${goal}`, `${rolled}, target ${goal}`)
  }
  if (row.minesCount != null) {
    const gems = row.diamondsCount ?? row.minesSelected?.length ?? 0
    return t(`${row.minesCount} Minen, ${gems} aufgedeckt`, `${row.minesCount} mines, ${gems} revealed`)
  }
  if (row.hiloCards) {
    const cards = row.hiloCards.split(' -> ')
    return (cards.length > 6 ? ['…', ...cards.slice(-5)] : cards).join(', ')
  }
  return null
}
