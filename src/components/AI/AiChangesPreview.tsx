import { useMemo, useState } from 'react'
import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useProfilesStore } from '../../store/profilesStore'
import { buildSettingsUpdate, checkChanges, formatPatchValue, type ProposedChange } from '../../utils/aiSettingsPatch'

/**
 * Vorschläge der KI mit Vorher und Nachher. Lockerere Grenzen, höhere Einsätze und echtes Setzen sind rot und
 * nicht angehakt. Es gilt erst etwas nach dem Klick auf „Übernehmen“.
 */
export function AiChangesPreview({ changes, sportSlugs, profileName }: {
  changes: ProposedChange[]
  sportSlugs?: string[]
  /** Vorgeschlagener Name, um das Ergebnis auch als Profil zu sichern */
  profileName?: string
}) {
  const t = useT()
  const settings = useAutoBetStore((s) => s.settings)
  const isRunning = useAutoBetStore((s) => s.isRunning)
  // Stand beim Eintreffen der Antwort, damit die Liste beim Bearbeiten nicht springt.
  const [base] = useState(settings)
  const checked = useMemo(() => checkChanges(changes, base, { sportSlugs }), [changes, base, sportSlugs])
  const [selected, setSelected] = useState<Record<string, boolean>>(() => Object.fromEntries(checked.map((c) => [c.field, c.valid && !c.unchanged && !c.risky])))
  const [name, setName] = useState(profileName || '')
  const [done, setDone] = useState('')

  if (checked.length === 0) return <p className="kit-note">{t('Die KI schlägt keine Änderung vor.', 'The AI proposes no change.')}</p>
  const usable = checked.filter((c) => c.valid && !c.unchanged)
  const picked = usable.filter((c) => selected[c.field])

  const apply = (asProfile: boolean) => {
    const current = useAutoBetStore.getState().settings
    const update = buildSettingsUpdate(picked, current)
    if (Object.keys(update).length === 0) return
    useAutoBetStore.getState().updateSettings(update)
    if (asProfile) {
      const profiles = useProfilesStore.getState()
      profiles.saveProfile(name.trim(), { autoBet: { ...current, ...update, enabled: false } })
      profiles.setLastLoaded('autobet', name.trim())
    }
    setDone(asProfile ? t(`Übernommen und als „${name.trim()}“ gesichert.`, `Applied and saved as “${name.trim()}”.`) : t('Übernommen.', 'Applied.'))
  }

  return (
    <div>
      <div className="kit-scroll">
        <table className="kit-table ai-changes">
          <thead><tr><th>{t('Einstellung', 'Setting')}</th><th>{t('Jetzt', 'Now')}</th><th>{t('Vorschlag', 'Proposal')}</th><th className="is-left">{t('Warum', 'Why')}</th></tr></thead>
          <tbody>
            {checked.map((c) => (
              <tr key={c.field}>
                <td><label className="kit-tick"><input type="checkbox" disabled={!c.valid || c.unchanged || !!done} checked={!!selected[c.field]} onChange={(event) => setSelected((old) => ({ ...old, [c.field]: event.target.checked }))} />{c.label}</label></td>
                <td>{formatPatchValue(c.before)}</td>
                <td>{c.valid ? formatPatchValue(c.after) : '—'}{c.unchanged && <small>{t('steht schon so', 'already set')}</small>}</td>
                <td className="is-left">{c.riskNote && <strong className="is-down">{c.riskNote}. </strong>}{c.problem && <strong>{t('Geht nicht', 'Not possible')}: {c.problem}. </strong>}{c.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {done ? <p className="kit-alert is-soft">{done}</p> : usable.length > 0 && (
        <div className="kit-bar ai-apply">
          <button type="button" className="pult-btn is-primary" disabled={picked.length === 0} onClick={() => apply(false)}>{t(`${picked.length} übernehmen`, `Apply ${picked.length}`)}</button>
          {profileName !== undefined && (
            <>
              <input type="text" value={name} aria-label={t('Name des Profils', 'Profile name')} placeholder={t('Name des Profils', 'Profile name')} onChange={(event) => setName(event.target.value)} />
              <button type="button" className="pult-btn" disabled={picked.length === 0 || !name.trim()} onClick={() => apply(true)}>{t('Übernehmen und als Profil sichern', 'Apply and save as profile')}</button>
            </>
          )}
          {isRunning && <p className="kit-note">{t('AutoBet läuft gerade. Änderungen gelten ab dem nächsten Suchlauf.', 'AutoBet is running. Changes apply from the next scan.')}</p>}
        </div>
      )}
    </div>
  )
}
