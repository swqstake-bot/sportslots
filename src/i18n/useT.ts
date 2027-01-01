import { useUiStore } from '../store/uiStore'

export type Language = 'de' | 'en'
export type Translate = (de: string, en: string) => string

const german: Translate = (de) => de
const english: Translate = (_de, en) => en

/** Die bisherige Oberfläche ist durchgehend englisch, umschaltbar ist nur die neue. */
function pick(state: { shell: string; language: Language }): Translate {
  return state.shell === 'pult' && state.language === 'de' ? german : english
}

/** Beide Texte stehen an der Stelle, an der sie gebraucht werden: t('Stoppen', 'Stop'). */
export function useT(): Translate {
  return useUiStore(pick)
}

/** Außerhalb von Komponenten. */
export function getT(): Translate {
  return pick(useUiStore.getState())
}

/** Schreibweise von Zahlen und Daten passend zur Sprache. */
export function numberLocale(): string {
  return getT()('de-DE', 'en-US')
}
