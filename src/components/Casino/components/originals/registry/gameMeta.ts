import { getT } from '../../../../../i18n/useT'

/** Gruppen der Spielübersicht */
export type OriginalsGameCategory = 'core' | 'action' | 'slots' | 'table'

const CATEGORY: Record<string, OriginalsGameCategory> = {
  dice: 'core', limbo: 'core', mines: 'core', plinko: 'core', keno: 'core',
  'slots-scarab': 'slots', 'slots-samurai': 'slots', 'tome-of-life': 'slots',
  blackjack: 'table', roulette: 'table', baccarat: 'table', 'video-poker': 'table',
}

export const CATEGORY_LABELS: Record<OriginalsGameCategory, string> = {
  get core() { return getT()('Klassiker', 'Classics') },
  get action() { return getT()('Action', 'Action') },
  get slots() { return getT()('Eigene Slots', 'Original slots') },
  get table() { return getT()('Tischspiele', 'Table games') },
}

export function getGameCategory(slug: string): OriginalsGameCategory {
  return CATEGORY[slug] ?? 'action'
}
