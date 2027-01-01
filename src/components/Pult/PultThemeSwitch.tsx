import { useUiStore } from '../../store/uiStore'
import { useT } from '../../i18n/useT'

export function PultThemeSwitch() {
  const t = useT()
  const theme = useUiStore((s) => s.pultTheme)
  const setTheme = useUiStore((s) => s.setPultTheme)
  return (
    <div className="pult-segment" role="group" aria-label={t('Aussehen', 'Appearance')}>
      <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>{t('Hell', 'Light')}</button>
      <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>{t('Dunkel', 'Dark')}</button>
    </div>
  )
}

export function PultLanguageSwitch() {
  const t = useT()
  const language = useUiStore((s) => s.language)
  const setLanguage = useUiStore((s) => s.setLanguage)
  return (
    <div className="pult-segment" role="group" aria-label={t('Sprache', 'Language')}>
      <button type="button" aria-pressed={language === 'de'} onClick={() => setLanguage('de')} lang="de">Deutsch</button>
      <button type="button" aria-pressed={language === 'en'} onClick={() => setLanguage('en')} lang="en">English</button>
    </div>
  )
}
