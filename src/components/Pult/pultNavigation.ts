import type { WorkspaceDestination } from '../AppShell/workspaceNavigation'
import type { Language } from '../../i18n/useT'
import type { AppView, CasinoMode } from '../../store/uiStore'

export type PultAreaId = 'casino' | 'sport' | 'jagd' | 'auswertung' | 'einstellungen'

type Label = Record<Language, string>

export interface PultTab {
  id: string
  label: Label
  destination: WorkspaceDestination
}

export interface PultArea {
  id: PultAreaId
  label: Label
  tabs: PultTab[]
}

/** Die fünf festen Bereiche. Jeder Reiter zeigt auf eine bestehende Seite. */
export const PULT_AREAS: PultArea[] = [
  {
    id: 'casino',
    label: { de: 'Casino', en: 'Casino' },
    tabs: [
      { id: 'slots', label: { de: 'Slots', en: 'Slots' }, destination: { view: 'casino', casinoMode: 'play' } },
      { id: 'originals', label: { de: 'Originals', en: 'Originals' }, destination: { view: 'casino', casinoMode: 'originals' } },
      { id: 'bonus-hunt', label: { de: 'Bonus Hunt', en: 'Bonus Hunt' }, destination: { view: 'casino', casinoMode: 'bonushunt' } },
      { id: 'regeln', label: { de: 'Guthaben-Regeln', en: 'Balance rules' }, destination: { view: 'casino', casinoMode: 'challengeHub', hubTab: 'autorun' } },
    ],
  },
  {
    id: 'sport',
    label: { de: 'Sport', en: 'Sports' },
    tabs: [
      { id: 'autobet', label: { de: 'AutoBet', en: 'AutoBet' }, destination: { view: 'sports', sportsTab: 'settings' } },
      { id: 'copy', label: { de: 'Kopieren', en: 'Copy' }, destination: { view: 'sports', sportsTab: 'copy' } },
      { id: 'bets', label: { de: 'Wettscheine', en: 'Bet slips' }, destination: { view: 'sports', sportsTab: 'bets' } },
      { id: 'results', label: { de: 'Ergebnisse', en: 'Results' }, destination: { view: 'sports', sportsTab: 'results' } },
      { id: 'logs', label: { de: 'Protokoll', en: 'Log' }, destination: { view: 'sports', sportsTab: 'logs' } },
    ],
  },
  {
    id: 'jagd',
    label: { de: 'Jagd', en: 'Hunt' },
    tabs: [
      { id: 'challenges', label: { de: 'Challenges', en: 'Challenges' }, destination: { view: 'casino', casinoMode: 'challengeHub', hubTab: 'casino' } },
      { id: 'promotions', label: { de: 'Aktionen', en: 'Promotions' }, destination: { view: 'casino', casinoMode: 'promotions' } },
      { id: 'archiv', label: { de: 'Verlauf', en: 'History' }, destination: { view: 'casino', casinoMode: 'challengeHub', hubTab: 'archive' } },
    ],
  },
  {
    id: 'auswertung',
    label: { de: 'Auswertung', en: 'Analysis' },
    tabs: [
      { id: 'konto', label: { de: 'Konto', en: 'Account' }, destination: { view: 'overview' } },
      { id: 'diagnose', label: { de: 'Diagnose', en: 'Diagnostics' }, destination: { view: 'casino', casinoMode: 'logs' } },
    ],
  },
  {
    id: 'einstellungen',
    label: { de: 'Einstellungen', en: 'Settings' },
    tabs: [{ id: 'settings', label: { de: 'Einstellungen', en: 'Settings' }, destination: { view: 'settings' } }],
  },
]

export interface PultLocation {
  view: AppView
  casinoMode: CasinoMode
  hubTab: 'casino' | 'autorun' | 'archive'
  sportsTab: 'settings' | 'logs' | 'bets' | 'copy' | 'results'
}

function matches(destination: WorkspaceDestination, at: PultLocation): boolean {
  if (destination.view !== at.view) return false
  if (at.view === 'casino') {
    return destination.casinoMode === at.casinoMode && (!destination.hubTab || destination.hubTab === at.hubTab)
  }
  return at.view !== 'sports' || destination.sportsTab === at.sportsTab
}

/** Bereich und Reiter zur aktuellen Seite. */
export function locatePult(at: PultLocation): { area: PultArea; tab: PultTab } {
  for (const area of PULT_AREAS) {
    const tab = area.tabs.find((entry) => matches(entry.destination, at))
    if (tab) return { area, tab }
  }
  return { area: PULT_AREAS[0], tab: PULT_AREAS[0].tabs[0] }
}

/** Bereich, zu dem ein laufender Bot gehört. */
export function areaOfDestination(destination: WorkspaceDestination): PultAreaId {
  return locatePult({
    view: destination.view,
    casinoMode: destination.casinoMode ?? 'play',
    hubTab: destination.hubTab ?? 'casino',
    sportsTab: destination.sportsTab ?? 'settings',
  }).area.id
}
