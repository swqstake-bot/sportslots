import { useState } from 'react'
import { useT } from '../../i18n/useT'
import { fetchSportsPromotions, type SportsPromotion } from '../../services/sportsPromotions'
import { useAutoBetStore } from '../../store/autoBetStore'
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch'
import { openExternalUrl } from '../../utils/openExternalUrl'
import { formatWhen } from '../Pult/pultFormat'
import { AiChangesPreview } from './AiChangesPreview'
import { AiBox, AiList } from './AiCommon'
import { useAiRun } from './useAiRun'

interface PromoAnswer {
  summary: string
  promoType: string
  requirements: Array<{ label: string; value: string }>
  autoBetFit: 'good' | 'partial' | 'manual-only'
  autoBetFitReason: string
  changes: ProposedChange[]
  profileName: string
  manualSteps: string[]
  warnings: string[]
  unclear: string[]
}

type Sports = Array<{ name: string; slug: string }>

const PROMO_CACHE_MS = 30 * 24 * 60 * 60 * 1000

function Promo({ promo, sports }: { promo: SportsPromotion; sports: Sports }) {
  const t = useT()
  const ai = useAiRun<PromoAnswer>('promo-reader', { scope: 'promo', key: `${promo.slug}:${promo.textHash}`, maxAgeMs: PROMO_CACHE_MS })
  const fit = {
    good: t('AutoBet kann das erfüllen.', 'AutoBet can do this.'),
    partial: t('AutoBet kann einen Teil erfüllen.', 'AutoBet can do part of it.'),
    'manual-only': t('Das geht nur von Hand.', 'This only works by hand.'),
  }

  const read = () => {
    void ai.run({
      promotion: { title: promo.title, summary: promo.summary, category: promo.category, start: promo.start, end: promo.end, overview: promo.overviewText, terms: promo.termsText },
      currentSettings: settingsForAi(useAutoBetStore.getState().settings),
      settingsCatalog: settingsCatalog(),
      sports: sports.map(({ slug, name }) => ({ slug, name })),
    })
  }

  const dates = [
    promo.upcoming && promo.start && t(`Beginnt ${formatWhen(Date.parse(promo.start))}`, `Starts ${formatWhen(Date.parse(promo.start))}`),
    promo.end && t(`Endet ${formatWhen(Date.parse(promo.end))}`, `Ends ${formatWhen(Date.parse(promo.end))}`),
  ].filter(Boolean).join('. ')

  return (
    <li>
      <h3>{promo.title}</h3>
      {promo.summary && <p>{promo.summary}</p>}
      {dates && <p className="kit-note">{dates}.</p>}
      <details>
        <summary>{t('Bedingungen', 'Terms')}</summary>
        <pre className="kit-log">{promo.overviewText}{promo.termsText && `\n\n${promo.termsText}`}</pre>
      </details>
      <div className="kit-bar">
        <button type="button" className="pult-btn" onClick={() => openExternalUrl(promo.url)}>{t('Bei Stake öffnen', 'Open on Stake')}</button>
      </div>
      <AiBox plain ai={ai} title={t('Bedingungen erklären und Einstellungen vorschlagen', 'Explain the terms and propose settings')} info={t('Die KI liest die Bedingungen und schlägt Einstellungen vor, die sie erfüllen.', 'The AI reads the terms and proposes settings that meet them.')}>
        <button type="button" className="pult-btn" disabled={ai.running} onClick={read}>{ai.running ? t('Wird gelesen…', 'Reading…') : ai.data ? t('Neu lesen', 'Read again') : t('Lesen lassen', 'Read')}</button>
        {ai.data && (
          <>
            {ai.cachedAt != null && <p className="kit-note">{t(`Gesicherte Antwort von ${formatWhen(ai.cachedAt)}, ohne neue Kosten.`, `Saved answer from ${formatWhen(ai.cachedAt)}, no new cost.`)}</p>}
            <p>{ai.data.summary}</p>
            <AiList title={t('Bedingungen', 'Conditions')} items={ai.data.requirements.map((r) => <><strong>{r.label}:</strong> {r.value}</>)} />
            <p><strong>{fit[ai.data.autoBetFit] ?? ai.data.autoBetFit}</strong> {ai.data.autoBetFitReason}</p>
            {ai.data.changes.length > 0 && <AiChangesPreview changes={ai.data.changes} sportSlugs={sports.map((sport) => sport.slug)} profileName={ai.data.profileName || promo.title} />}
            <AiList title={t('Von Hand', 'By hand')} items={ai.data.manualSteps} />
            <AiList title={t('Macht die Aktion ungültig', 'Voids the promotion')} items={ai.data.warnings} />
            <AiList title={t('Im Text unklar', 'Unclear in the text')} items={ai.data.unclear} />
          </>
        )}
      </AiBox>
    </li>
  )
}

/** Aktuelle Sportaktionen von Stake. */
export function SportsPromotionsPanel({ sports }: { sports: Sports }) {
  const t = useT()
  const [promos, setPromos] = useState<SportsPromotion[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = async (force = false) => {
    setLoading(true)
    setError('')
    try {
      setPromos(await fetchSportsPromotions(force))
    } catch (reason) {
      setError(t(`Die Aktionen ließen sich nicht laden (${reason instanceof Error ? reason.message : reason}).`, `The promotions could not be loaded (${reason instanceof Error ? reason.message : reason}).`))
    } finally {
      setLoading(false)
    }
  }

  return (
    <details className="kit-panel kit-fold ai-box" onToggle={(event) => { if (event.currentTarget.open && event.target === event.currentTarget && !promos && !loading) void load() }}>
      <summary>{t('Sportaktionen von Stake', 'Stake sports promotions')}{promos && ` (${promos.length})`}</summary>
      <div className="kit-bar"><button type="button" className="pult-btn" disabled={loading} onClick={() => void load(true)}>{loading ? t('Lädt…', 'Loading…') : t('Neu laden', 'Reload')}</button></div>
      {error && <p className="kit-alert">{error}</p>}
      {promos?.length === 0 && <p className="kit-empty">{t('Gerade gibt es keine Sportaktion.', 'There is no sports promotion right now.')}</p>}
      <ul className="ai-promos">{promos?.map((promo) => <Promo key={promo.slug} promo={promo} sports={sports} />)}</ul>
    </details>
  )
}
