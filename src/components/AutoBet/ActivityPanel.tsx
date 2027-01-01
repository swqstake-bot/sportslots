import { useMemo, useState } from 'react'
import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useCopyBetStore } from '../../store/copyBetStore'
import { AiDiagnosePanel } from '../AI/AiDiagnosePanel'
import { Segment } from '../Pult/kit'
import { formatWhen } from '../Pult/pultFormat'
import type { Sport } from './AutoBetView'

type Source = 'all' | 'autobet' | 'copy'

export interface ActivityLine {
  id: string
  timestamp: number
  type: 'info' | 'success' | 'warning' | 'error'
  message: string
  channel?: string
  details?: string
}

export function ActivityList({ lines, empty }: { lines: ActivityLine[]; empty: string }) {
  if (lines.length === 0) return <p className="kit-empty">{empty}</p>
  return (
    <ol className="kit-scroll activity">
      {lines.map((line) => (
        <li key={`${line.channel}-${line.id}`} className={`is-${line.type}`}>
          <time>{formatWhen(line.timestamp)}</time>
          {line.channel && <span>{line.channel}</span>}
          <p title={line.details}>{line.message}</p>
        </li>
      ))}
    </ol>
  )
}

/** Was AutoBet und Kopieren getan haben, neueste zuerst. */
export function ActivityPanel({ sports }: { sports: Sport[] }) {
  const t = useT()
  const [source, setSource] = useState<Source>('all')
  const autoLogs = useAutoBetStore((s) => s.logs)
  const copyLogs = useCopyBetStore((s) => s.logs)
  const copied = t('Kopieren', 'Copy')
  const lines = useMemo<ActivityLine[]>(() => [
    ...(source === 'copy' ? [] : autoLogs.map((log) => ({ ...log, channel: 'AutoBet', details: [log.source, log.correlationId].filter(Boolean).join(' ') || undefined }))),
    ...(source === 'autobet' ? [] : copyLogs.map((log) => ({ ...log, channel: copied }))),
  ].sort((a, b) => b.timestamp - a.timestamp), [autoLogs, copyLogs, source, copied])

  const clear = () => {
    if (source !== 'copy') useAutoBetStore.getState().clearLogs()
    if (source !== 'autobet') useCopyBetStore.getState().clearLogs()
  }

  return (
    <div className="kit kit-main">
      <section className="kit-panel">
        <div className="kit-head">
          <Segment of={[source, setSource]} label={t('Herkunft', 'Source')} options={[['all', t('Alles', 'All')], ['autobet', 'AutoBet'], ['copy', copied]]} />
          <button type="button" className="pult-btn" disabled={lines.length === 0} onClick={clear}>{t('Leeren', 'Clear')}</button>
        </div>
        <ActivityList lines={lines} empty={t('Hier steht, was AutoBet und Kopieren tun.', 'This shows what AutoBet and Copy do.')} />
      </section>
      {source !== 'copy' && <AiDiagnosePanel sportSlugs={sports.map((sport) => sport.slug)} />}
    </div>
  )
}
