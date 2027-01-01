import type { ReactNode } from 'react'
import { useT } from '../../i18n/useT'
import { useUiStore } from '../../store/uiStore'
import { formatCost } from '../../services/aiClient'
import type { AiRunState } from './useAiRun'
import './ai.css'

/** Aufklappbarer KI-Helfer: Erklärung, Hinweis ohne Schlüssel, Fehler, Antwort und Kosten sind überall gleich. */
export function AiBox({ title, info, ai, plain, onToggle, children }: {
  title: string
  info: string
  ai: Pick<AiRunState<unknown>, 'hasKey' | 'error' | 'costUsd' | 'model' | 'data'>
  /** Ohne eigene Karte, für die Anzeige in einer anderen */
  plain?: boolean
  onToggle?: (open: boolean) => void
  children: ReactNode
}) {
  const t = useT()
  return (
    <details className={plain ? 'ai-box' : 'kit-panel kit-fold ai-box'} onToggle={onToggle && ((event) => onToggle(event.currentTarget.open))}>
      <summary>{title}<small>{t('KI', 'AI')}</small></summary>
      <p className="kit-note">{info}</p>
      {ai.hasKey === false ? (
        <p>
          {t('Dafür brauchst du einen Anthropic-Schlüssel. Trag ihn in den', 'This needs an Anthropic key. Add it in the')}{' '}
          <button type="button" className="kit-link" onClick={() => useUiStore.getState().setCurrentView('settings')}>{t('Einstellungen', 'settings')}</button>{' '}
          {t('unter „KI“ ein.', 'under “AI”.')}
        </p>
      ) : children}
      {ai.error && <p className="kit-alert">{ai.error}</p>}
      {(ai.data != null || ai.costUsd != null) && <AiCost costUsd={ai.costUsd} model={ai.data != null ? ai.model : null} />}
    </details>
  )
}

function AiCost({ costUsd, model }: { costUsd: number | null; model: string | null }) {
  const t = useT()
  const parts = [model, costUsd != null && t(`Kosten ${formatCost(costUsd)}`, `cost ${formatCost(costUsd)}`)].filter(Boolean).join(', ')
  return <p className="kit-note ai-cost">{parts && `${parts}. `}{t('Die KI kann sich irren und setzt selbst nichts.', 'The AI can be wrong and never places bets itself.')}</p>
}

/** Überschrift mit Liste; ohne Einträge nichts. */
export function AiList({ title, items }: { title?: string; items: ReactNode[] }) {
  if (items.length === 0) return null
  return (
    <div>
      {title && <h4>{title}</h4>}
      <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
    </div>
  )
}
