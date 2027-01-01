import { useMemo } from 'react'
import { useT } from '../../i18n/useT'
import type { SportBet } from '../../store/userStore'
import { openExternalUrl } from '../../utils/openExternalUrl'
import { buildNewsCheckInput, newsCheckCacheKey } from '../../utils/slipNewsInput'
import { formatWhen } from '../Pult/pultFormat'
import { AiBox } from './AiCommon'
import { useAiRun } from './useAiRun'

type Verdict = 'ok' | 'caution' | 'risk' | 'unknown'

interface NewsAnswer {
  summary: string
  legs: Array<{ index: number; verdict: Verdict; headline: string; points: string[]; sources: Array<{ title: string; url: string }> }>
  notes: string
}

const NEWS_CACHE_MS = 3 * 60 * 60 * 1000
const ORDER: Verdict[] = ['risk', 'caution', 'unknown', 'ok']

/** Sucht Nachrichten (Verletzungen, Aufstellungen, Absagen) zu den offenen Tipps eines Scheins. */
export function AiSlipNewsCheck({ bet }: { bet: SportBet }) {
  const t = useT()
  const input = useMemo(() => buildNewsCheckInput(bet), [bet])
  const ai = useAiRun<NewsAnswer>('slip-news-check', { scope: 'news', key: newsCheckCacheKey(bet), maxAgeMs: NEWS_CACHE_MS })
  if (input.openLegs === 0) return null

  const verdicts: Record<Verdict, string> = { ok: t('unauffällig', 'fine'), caution: t('aufpassen', 'caution'), risk: t('riskant', 'risky'), unknown: t('nichts gefunden', 'nothing found') }
  const legs = [...(ai.data?.legs ?? [])].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict))

  return (
    <AiBox
      plain
      ai={ai}
      title={t('Nachrichten zu den Spielen', 'News about the events')}
      info={t(
        `Sucht im Netz nach Verletzungen, Aufstellungen und Absagen${input.skippedLegs > 0 ? `, nur für die ersten ${input.legs.length} von ${input.openLegs} offenen Tipps` : ''}. Kostet mehr als die anderen KI-Helfer.`,
        `Searches the web for injuries, lineups and postponements${input.skippedLegs > 0 ? `, only for the first ${input.legs.length} of ${input.openLegs} open legs` : ''}. Costs more than the other AI helpers.`
      )}
    >
      <button type="button" className="pult-btn" disabled={ai.running} onClick={() => void ai.run({ now: input.now, legs: input.legs })}>
        {ai.running ? t('Sucht, bis zu einer Minute…', 'Searching, up to a minute…') : ai.data ? t('Neu suchen', 'Search again') : t('Suchen', 'Search')}
      </button>
      {ai.data && (
        <>
          {ai.cachedAt != null && <p className="kit-note">{t(`Gesicherte Antwort von ${formatWhen(ai.cachedAt)}, ohne neue Kosten.`, `Saved answer from ${formatWhen(ai.cachedAt)}, no new cost.`)}</p>}
          <p>{ai.data.summary}</p>
          {legs.map((leg) => {
            const source = input.legs.find((entry) => entry.index === leg.index)
            return (
              <div key={leg.index}>
                <h4>{source ? `${source.pick}, ${source.fixture}` : t(`Tipp ${leg.index + 1}`, `Leg ${leg.index + 1}`)}: <span className={leg.verdict === 'risk' ? 'is-down' : leg.verdict === 'caution' ? 'is-warn' : undefined}>{verdicts[leg.verdict] ?? leg.verdict}</span></h4>
                <p>{leg.headline}</p>
                {leg.points.length > 0 && <ul>{leg.points.map((point, i) => <li key={i}>{point}</li>)}</ul>}
                {leg.sources.slice(0, 4).map((link, i) => <p key={i}><button type="button" className="kit-link" title={link.url} onClick={() => openExternalUrl(link.url)}>{link.title || link.url}</button></p>)}
              </div>
            )
          })}
          {ai.data.notes && <p className="kit-note">{ai.data.notes}</p>}
        </>
      )}
    </AiBox>
  )
}
