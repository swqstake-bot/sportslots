import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useProfilesStore } from '../../store/profilesStore'
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch'
import type { BetJournalEntry } from '../../utils/betJournal'
import { buildAnalystInput } from '../../utils/journalAiSummary'
import { AiChangesPreview } from './AiChangesPreview'
import { AiBox, AiList } from './AiCommon'
import { useAiRun } from './useAiRun'

interface AnalystAnswer {
  headline: string
  sections: Array<{ title: string; points: string[] }>
  suggestions: Array<{ title: string; detail: string; profile: string; changes: ProposedChange[] }>
  dataQuality: string
}

const PROFILE_KEYS = ['strategy', 'sportSlug', 'gameType', 'minOdds', 'maxOdds', 'minLegs', 'maxLegs', 'stakeMode', 'amount', 'onlyToday'] as const

/** Auswertung der Ergebnisse. Die KI bekommt nur die Summen der App, nie die einzelnen Scheine. */
export function AiAnalystPanel({ entries, periodLabel, sourceLabel }: { entries: BetJournalEntry[]; periodLabel: string; sourceLabel: string }) {
  const t = useT()
  const ai = useAiRun<AnalystAnswer>('results-analyst')
  const lastLoaded = useProfilesStore((s) => s.lastLoaded.autobet)
  const settled = entries.filter((entry) => entry.result !== 'pending' && entry.result !== 'void').length

  const analyse = () => {
    const store = useProfilesStore.getState()
    void ai.run({
      ...buildAnalystInput(entries, { periodLabel, sourceLabel }),
      currentAutoBetSettings: settingsForAi(useAutoBetStore.getState().settings),
      currentProfile: store.lastLoaded.autobet || null,
      savedProfiles: store.profiles.slice(0, 20).map(({ name, autoBet }) => ({
        name,
        autoBet: autoBet ? Object.fromEntries(PROFILE_KEYS.map((key) => [key, autoBet[key]])) : null,
        shield: autoBet?.stakeShield?.enabled ?? null,
      })),
      settingsCatalog: settingsCatalog(),
    })
  }

  return (
    <AiBox ai={ai} title={t('Ergebnisse auswerten lassen', 'Have the results analysed')} info={t('Die KI bekommt die Summen dieser Ansicht, nicht deine einzelnen Scheine.', 'The AI gets the totals of this view, not your individual slips.')}>
      <button type="button" className="pult-btn" disabled={ai.running || settled === 0} onClick={analyse}>{ai.running ? t('Wird ausgewertet…', 'Analysing…') : t('Auswerten', 'Analyse')}</button>
      {settled < 100 && !ai.data && <p className="kit-note">{settled === 0 ? t('In dieser Ansicht ist noch kein Schein abgerechnet.', 'No settled slip in this view yet.') : t('Unter 100 abgerechneten Scheinen können Muster reiner Zufall sein.', 'With fewer than 100 settled slips, patterns may be pure chance.')}</p>}
      {ai.data && (
        <>
          <p>{ai.data.headline}</p>
          {ai.data.sections.map((section, i) => <AiList key={i} title={section.title} items={section.points} />)}
          {ai.data.suggestions.length > 0 && <h4>{t('Vorschläge', 'Suggestions')}</h4>}
          {ai.data.suggestions.map((idea, i) => (
            <div key={i}>
              <p><strong>{idea.title}{idea.profile && ` (${idea.profile})`}</strong><br />{idea.detail}</p>
              {idea.profile && idea.profile !== lastLoaded && idea.changes.length > 0 && <p className="kit-note">{t(`Lade zuerst das Profil „${idea.profile}“. Übernommen wird in die aktuellen AutoBet-Einstellungen.`, `Load the profile “${idea.profile}” first. Changes go into the current AutoBet settings.`)}</p>}
              {idea.changes.length > 0 && <AiChangesPreview changes={idea.changes} />}
            </div>
          ))}
          <p className="kit-note">{ai.data.dataQuality}</p>
        </>
      )}
    </AiBox>
  )
}
