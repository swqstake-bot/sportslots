import type { Translate } from '../../i18n/useT'
import type { JournalGroupBy } from '../../utils/betJournal'

/** Name und Wirkung einer Strategie. Unbekannte Namen stammen aus alten Profilen und laufen wie „Smart“. */
export function strategyText(t: Translate, id: string): { name: string; info: string } {
  const texts: Record<string, [name: string, info: string]> = {
    Smart: [t('Gemischt', 'Smart'), t('Zufällige Spiele und Quoten innerhalb deiner Spanne, die nächsten Anstoßzeiten zuerst.', 'Random fixtures and lines inside your odds range, next kickoffs first.')],
    Conservative: [t('Vorsichtig', 'Conservative'), t('Die niedrigsten Quoten deiner Spanne und immer die kleinste Anzahl Tipps.', 'The lowest odds of your range and always the minimum number of legs.')],
    Aggressive: [t('Riskant', 'Aggressive'), t('Die höchsten Quoten deiner Spanne und immer die größte Anzahl Tipps.', 'The highest odds of your range and always the maximum number of legs.')],
    Balanced: [t('Ausgewogen', 'Balanced'), t('Quoten um die Mitte deiner Spanne.', 'Odds around the middle of your range.')],
    Favorites: [t('Favoriten', 'Favorites'), t('Nur das niedrigste Drittel der Quoten, Anzahl der Tipps zufällig.', 'Only the lowest third of the odds, random number of legs.')],
    Underdogs: [t('Außenseiter', 'Underdogs'), t('Nur das höchste Drittel der Quoten, Anzahl der Tipps zufällig.', 'Only the highest third of the odds, random number of legs.')],
    ValueHunter: [t('Kleinste Marge', 'Lowest margin'), t('Märkte, bei denen Stake am wenigsten einbehält.', 'Markets where Stake keeps the least.')],
    RandomOdds: [t('Zufall', 'Random'), t('Alle passenden Quoten in zufälliger Reihenfolge.', 'All matching odds in random order.')],
  }
  const [name, info] = texts[id] ?? [id, t('Aus einer älteren Version gespeichert, läuft wie „Gemischt“.', 'Saved by an older version, runs like Smart.')]
  return { name, info }
}

export function groupText(t: Translate, id: JournalGroupBy): string {
  return {
    strategy: t('Strategie', 'Strategy'),
    profile: t('Profil', 'Profile'),
    sport: t('Sportart', 'Sport'),
    legs: t('Anzahl Tipps', 'Legs'),
    odds: t('Gesamtquote', 'Total odds'),
    shield: 'Stake Shield',
    live: t('Live oder vorab', 'Live or upcoming'),
    source: t('Herkunft', 'Source'),
    weekday: t('Wochentag', 'Weekday'),
  }[id]
}

/** Zeilenname in der Auswertung. */
export function bucketText(t: Translate, by: JournalGroupBy, key: string): string {
  if (by === 'strategy' && !key.startsWith('(') && key !== 'unknown') return strategyText(t, key).name
  const texts: Record<string, string> = {
    unknown: t('unbekannt', 'unknown'),
    autobet: 'AutoBet',
    copy: t('Kopiert', 'Copied'),
    untagged: t('Von Hand', 'By hand'),
    '(copy)': t('Kopiert', 'Copied'),
    '(untagged)': t('Von Hand', 'By hand'),
    '(no profile)': t('Ohne Profil', 'No profile'),
    'under 2': t('unter 2', 'under 2'),
    'with shield': t('Mit Shield', 'With shield'),
    'no shield': t('Ohne Shield', 'No shield'),
    live: 'Live',
    upcoming: t('Vorab', 'Upcoming'),
    Mon: t('Montag', 'Monday'),
    Tue: t('Dienstag', 'Tuesday'),
    Wed: t('Mittwoch', 'Wednesday'),
    Thu: t('Donnerstag', 'Thursday'),
    Fri: t('Freitag', 'Friday'),
    Sat: t('Samstag', 'Saturday'),
    Sun: t('Sonntag', 'Sunday'),
  }
  return texts[key] ?? key
}
