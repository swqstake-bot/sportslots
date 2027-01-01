import { useRef, useState } from 'react'
import { useT } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useCopyBetStore } from '../../store/copyBetStore'
import { useProfilesStore, type BotProfile, type ProfileSlot } from '../../store/profilesStore'

const KEY = { autobet: 'autoBet', copybet: 'copyBet' } as const

/** Gesicherte Einstellungen von AutoBet oder Kopieren. Beide liegen in einer Liste. */
export function ProfilesPanel({ mode }: { mode: ProfileSlot }) {
  const t = useT()
  const { profiles, lastLoaded, saveProfile, deleteProfile, exportProfiles, importProfiles, setLastLoaded } = useProfilesStore()
  const [name, setName] = useState('')
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const own = profiles.filter((profile) => profile[KEY[mode]])

  const save = () => {
    const title = name.trim()
    if (!title) return
    if (own.some((profile) => profile.name === title) && !window.confirm(t(`„${title}“ gibt es schon. Überschreiben?`, `“${title}” already exists. Overwrite it?`))) return
    saveProfile(title, mode === 'autobet' ? { autoBet: { ...useAutoBetStore.getState().settings, enabled: false } } : { copyBet: useCopyBetStore.getState().settings })
    setLastLoaded(mode, title)
    setName('')
    setMessage({ text: t(`„${title}“ gesichert.`, `“${title}” saved.`) })
  }

  const load = (profile: BotProfile) => {
    if (mode === 'autobet' && profile.autoBet) useAutoBetStore.getState().updateSettings(profile.autoBet)
    if (mode === 'copybet' && profile.copyBet) useCopyBetStore.getState().updateSettings(profile.copyBet)
    setLastLoaded(mode, profile.name)
    setMessage({ text: t(`„${profile.name}“ geladen.`, `“${profile.name}” loaded.`) })
  }

  const remove = (profile: BotProfile) => {
    if (window.confirm(t(`Profil „${profile.name}“ löschen?`, `Delete the profile “${profile.name}”?`))) deleteProfile(profile.id)
  }

  const toFile = () => {
    const url = URL.createObjectURL(new Blob([exportProfiles()], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `swqbot-profile-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const fromFile = async (chosen: File | undefined) => {
    if (!chosen) return
    const result = importProfiles(await chosen.text())
    setMessage(result.success
      ? { text: t(`${result.imported} Profile geladen.`, `${result.imported} profiles loaded.`) }
      : { bad: true, text: t('In dieser Datei stehen keine Profile.', 'This file contains no profiles.') })
  }

  return (
    <details>
      <summary>{t('Gesicherte Einstellungen', 'Saved settings')}{own.length > 0 && <span>{own.length}</span>}</summary>
      <div className="kit-go">
        <input type="text" value={name} aria-label={t('Name', 'Name')} placeholder={t('Name', 'Name')} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') save() }} />
        <button type="button" className="pult-btn" disabled={!name.trim()} onClick={save}>{t('Sichern', 'Save')}</button>
      </div>
      {message && <p className={`kit-alert${message.bad ? '' : ' is-soft'}`} role="status">{message.text}</p>}
      <ul className="kit-saved">
        {own.map((profile) => (
          <li key={profile.id}>
            <button type="button" className="kit-link" title={t('Laden', 'Load')} onClick={() => load(profile)}>{profile.name}</button>
            {profile.name === lastLoaded[mode] && <small>{t('zuletzt geladen', 'last loaded')}</small>}
            <button type="button" className="pult-icon-btn" aria-label={t(`${profile.name} löschen`, `Delete ${profile.name}`)} onClick={() => remove(profile)}>✕</button>
          </li>
        ))}
      </ul>
      <div className="kit-go">
        <button type="button" className="pult-btn is-quiet" disabled={profiles.length === 0} onClick={toFile}>{t('Alle als Datei', 'All to a file')}</button>
        <button type="button" className="pult-btn is-quiet" onClick={() => file.current?.click()}>{t('Aus Datei', 'From a file')}</button>
        <input ref={file} type="file" accept=".json" hidden aria-label={t('Profile aus einer Datei', 'Profiles from a file')} onChange={(event) => { void fromFile(event.target.files?.[0]); event.target.value = '' }} />
      </div>
    </details>
  )
}
