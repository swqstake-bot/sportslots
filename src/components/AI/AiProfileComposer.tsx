import { useState } from 'react'
import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { settingsCatalog, settingsForAi, type ProposedChange } from '../../utils/aiSettingsPatch'
import { AiChangesPreview } from './AiChangesPreview'
import { AiBox, AiList } from './AiCommon'
import { useAiRun } from './useAiRun'

interface ProfileAnswer {
  summary: string
  changes: ProposedChange[]
  unmapped: string[]
  assumptions: string[]
  profileName: string
}

/** Ein Satz wird zu Änderungen an den AutoBet-Einstellungen, die man vor dem Übernehmen sieht. */
export function AiProfileComposer({ sports }: { sports: Array<{ name: string; slug: string }> }) {
  const t = useT()
  const [text, setText] = useState('')
  const ai = useAiRun<ProfileAnswer>('autobet-profile')

  const build = () => {
    void ai.run({
      description: text.trim(),
      today: new Date().toDateString(),
      currentSettings: settingsForAi(useAutoBetStore.getState().settings),
      settingsCatalog: settingsCatalog(),
      sports: sports.map(({ slug, name }) => ({ slug, name })),
    })
  }

  return (
    <AiBox ai={ai} title={t('Einstellungen in einem Satz beschreiben', 'Describe the settings in one sentence')} info={t('Schreib, was AutoBet tun soll. Du siehst jede Änderung, bevor sie gilt.', 'Write what AutoBet should do. You see every change before it applies.')}>
      <textarea
        className="kit-code is-text"
        value={text}
        maxLength={600}
        aria-label={t('Was soll AutoBet tun?', 'What should AutoBet do?')}
        placeholder={t('Heute Tennis, Quote 1,3 bis 1,6 je Tipp, 3 Tipps, höchstens 2 $ je Schein, Schluss bei 20 $ Verlust', 'Tennis today, odds 1.3 to 1.6 per pick, 3 legs, at most $2 per slip, stop at a loss of $20')}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="button" className="pult-btn" disabled={ai.running || text.trim().length < 5} onClick={build}>{ai.running ? t('Wird übersetzt…', 'Translating…') : t('Vorschlag machen', 'Make a proposal')}</button>
      {ai.data && (
        <>
          <p>{ai.data.summary}</p>
          <AiChangesPreview changes={ai.data.changes} sportSlugs={sports.map((sport) => sport.slug)} profileName={ai.data.profileName} />
          <AiList title={t('Geht mit AutoBet nicht', 'Not possible with AutoBet')} items={ai.data.unmapped} />
          <AiList title={t('Angenommen', 'Assumed')} items={ai.data.assumptions} />
        </>
      )}
    </AiBox>
  )
}
