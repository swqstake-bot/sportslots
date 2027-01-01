import { useState } from 'react'
import type { OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import { deleteProfile, exportProfileJson, loadProfiles, saveProfilesForGame, upsertProfile } from '../profileStorage'
import { Check } from '../../../../Pult/kit'
import { useT } from '../../../../../i18n/useT'

interface SavedStrategiesProps {
  options: OriginalsWorkbenchOptions
  gameSlug: string
  onLoad: (options: OriginalsWorkbenchOptions) => void
  disabled: boolean
}

export default function SavedStrategies({ options, gameSlug, onLoad, disabled }: SavedStrategiesProps) {
  const t = useT()
  const [profiles, setProfiles] = useState(() => loadProfiles(gameSlug))
  const [picked, setPicked] = useState(() => loadProfiles(gameSlug).find((profile) => profile.loadOnStart)?.name ?? '')
  const [name, setName] = useState(picked)
  const [copied, setCopied] = useState(false)
  const active = profiles.find((profile) => profile.name === picked)
  const current = { ...options, game: gameSlug }

  const load = (next: string) => {
    setPicked(next)
    const profile = profiles.find((entry) => entry.name === next)
    if (!profile) return
    setName(next)
    onLoad({ ...profile.options, game: gameSlug })
  }
  const save = () => {
    const title = name.trim()
    if (!title) return
    const existing = profiles.find((profile) => profile.name === title)
    setProfiles(upsertProfile({ name: title, options: current, lastUsed: true, favorite: existing?.favorite, loadOnStart: existing?.loadOnStart }, gameSlug))
    setPicked(title)
  }
  const loadOnStart = (on: boolean) => {
    const next = profiles.map((profile) => ({ ...profile, loadOnStart: on && profile.name === picked }))
    saveProfilesForGame(gameSlug, next)
    setProfiles(next)
  }
  const copy = () => {
    void navigator.clipboard?.writeText(exportProfileJson({ name: name.trim() || t('Strategie', 'Strategy'), options: current }))
      .then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })
      .catch(() => {})
  }

  return (
    <>
      {profiles.length > 0 && (
        <label className="pult-set-field">
          <span>{t('Laden', 'Load')}</span>
          <select value={picked} disabled={disabled} onChange={(event) => load(event.target.value)}>
            <option value="">{t('Strategie wählen …', 'Pick a strategy …')}</option>
            {profiles.map((profile) => <option key={profile.name} value={profile.name}>{profile.name}</option>)}
          </select>
        </label>
      )}
      {active && (
        <>
          <Check of={[Boolean(active.loadOnStart), loadOnStart]} label={t('Beim Öffnen des Spiels laden', 'Load when opening the game')} disabled={disabled} />
          <div className="kit-bar">
            <button type="button" className="pult-btn is-quiet" disabled={disabled} onClick={() => { setProfiles(deleteProfile(active.name, gameSlug)); setPicked('') }}>{t(`„${active.name}“ löschen`, `Delete “${active.name}”`)}</button>
          </div>
        </>
      )}
      <label className="pult-set-field">
        <span>{t('Jetzige Einstellungen speichern als', 'Save current settings as')}</span>
        <input type="text" value={name} disabled={disabled} placeholder={t('Name', 'Name')} onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="kit-bar">
        <button type="button" className="pult-btn" disabled={disabled || !name.trim()} onClick={save}>{t('Speichern', 'Save')}</button>
        <button type="button" className="pult-btn" onClick={copy} title={t('Zum Einfügen im Code-Modus', 'To paste in code mode')}>{copied ? t('Kopiert', 'Copied') : t('Als Profil kopieren', 'Copy as profile')}</button>
      </div>
    </>
  )
}
