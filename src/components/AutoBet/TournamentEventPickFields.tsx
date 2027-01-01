import { useEffect, useState } from 'react'
import { StakeApi } from '../../api/client'
import { Queries } from '../../api/queries'
import { useT } from '../../i18n/useT'
import type { AutoBetSettings } from '../../store/autoBetStore'
import { Field } from '../Pult/kit'
import type { Sport } from './AutoBetView'

interface Tournament { key: string; category: string; slug: string; label: string; events: number }

function listTournaments(data: any): Tournament[] {
  const list: Tournament[] = []
  for (const category of data?.slugSport?.categoryList ?? []) {
    for (const item of category.tournamentList ?? []) {
      if (!item.slug) continue
      const events = Number(item.fixtureCount) || 0
      list.push({ key: `${category.slug}/${item.slug}`, category: category.slug || '', slug: item.slug, label: `${category.name || category.slug}, ${item.name || item.slug}${events ? ` (${events})` : ''}`, events })
    }
  }
  return list.sort((a, b) => b.events - a.events || a.label.localeCompare(b.label))
}

/** AutoBet auf ein Turnier beschränken: aus der Liste oder über den Link von Stake. */
export function TournamentEventPickFields({ settings, update, sports }: { settings: AutoBetSettings; update: (part: Partial<AutoBetSettings>) => void; sports: Sport[] }) {
  const t = useT()
  const sport = settings.eventTournamentSport || ''
  const [loaded, setLoaded] = useState<{ sport: string; list: Tournament[]; failed?: boolean }>({ sport: '', list: [] })

  useEffect(() => {
    if (!sport) return
    let gone = false
    StakeApi.query<unknown>(Queries.TournamentTableList, { sport }).then(
      (response) => { if (!gone) setLoaded({ sport, list: listTournaments(response.data) }) },
      () => { if (!gone) setLoaded({ sport, list: [], failed: true }) }
    )
    return () => {
      gone = true
    }
  }, [sport])

  const ready = loaded.sport === sport
  const list = ready ? loaded.list : []
  const chosen = settings.eventTournamentCategory && settings.eventTournamentSlug ? `${settings.eventTournamentCategory}/${settings.eventTournamentSlug}` : ''
  const choose = (key: string) => {
    const item = list.find((entry) => entry.key === key)
    update({ eventTournamentCategory: item?.category ?? '', eventTournamentSlug: item?.slug ?? '', eventTournamentUrl: '' })
  }
  const empty = !sport
    ? t('Erst die Sportart wählen', 'Choose the sport first')
    : !ready
      ? t('Lädt', 'Loading')
      : loaded.failed
        ? t('Liste nicht geladen', 'List not loaded')
        : list.length
          ? t('Bitte wählen', 'Please choose')
          : t('Keine Turniere gefunden', 'No tournaments found')

  return (
    <div className="kit-form">
      <Field label={t('Sportart des Turniers', 'Tournament sport')}>
        <select value={sport} onChange={(e) => update({ eventTournamentSport: e.target.value, eventTournamentCategory: '', eventTournamentSlug: '', eventTournamentUrl: '' })}>
          <option value="">{t('Kein festes Turnier', 'No fixed tournament')}</option>
          {sports.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
        </select>
      </Field>
      <Field label={t('Turnier', 'Tournament')}>
        <select value={chosen} disabled={!list.length && !chosen} onChange={(e) => choose(e.target.value)}>
          <option value="">{empty}</option>
          {chosen && !list.some((entry) => entry.key === chosen) && <option value={chosen}>{settings.eventTournamentSlug}</option>}
          {list.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
        </select>
      </Field>
      <Field label={t('Oder Link von Stake', 'Or Stake link')}>
        <input
          type="text"
          value={settings.eventTournamentUrl || ''}
          placeholder="https://stake.com/sports/…"
          onChange={(e) => update(e.target.value.trim() ? { eventTournamentUrl: e.target.value, eventTournamentSport: '', eventTournamentCategory: '', eventTournamentSlug: '' } : { eventTournamentUrl: '' })}
        />
      </Field>
    </div>
  )
}
