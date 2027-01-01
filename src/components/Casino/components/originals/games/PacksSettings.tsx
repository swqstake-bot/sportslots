import { useCallback, useEffect, useState } from 'react'
import { Check, Row } from '../../../../Pult/kit'
import { useT } from '../../../../../i18n/useT'
import { fetchPacksProgress } from '../../../api/stakeOriginalsBets'
import { getCurrencyLabel } from '../../../utils/currencyMeta'
import { PACKS_PROGRESS_LOG_INTERVAL_MS, PACKS_TOTAL_CARDS, packsHuntAmountForCurrency, publishPacksProgress } from '../../../utils/packsProgress'
import type { GameSettingsProps } from './GameSettings'

export default function PacksSettings({ options: o, patch, disabled, currency }: Omit<GameSettingsProps, 'slug'>) {
  const t = useT()
  const [collected, setCollected] = useState<number | null>(null)
  const [error, setError] = useState('')
  const hunting = Boolean(o.huntPacksCards)
  const lowest = packsHuntAmountForCurrency(currency)
  const unit = getCurrencyLabel(currency) || currency.toUpperCase()

  const refresh = useCallback(async () => {
    try {
      const progress = await fetchPacksProgress()
      setCollected(progress.collected)
      setError('')
      publishPacksProgress(progress.collected)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [])
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    // Während des Sammelns meldet der Lauf jeden Fund; die Abfrage fängt nur ab, was daneben passiert.
    const timer = hunting ? setInterval(() => void refresh(), PACKS_PROGRESS_LOG_INTERVAL_MS) : undefined
    const onProgress = (event: Event) => {
      const next = Number((event as CustomEvent)?.detail?.collected)
      if (Number.isFinite(next)) setCollected(next)
    }
    window.addEventListener('packs-progress', onProgress)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      window.removeEventListener('packs-progress', onProgress)
    }
  }, [hunting, refresh])

  return (
    <>
      <Row label={t('Gesammelte Karten', 'Collected cards')}><strong>{collected ?? '—'} / {PACKS_TOTAL_CARDS}</strong></Row>
      <progress className="kit-progress" max={PACKS_TOTAL_CARDS} value={collected ?? 0} aria-label={t('Gesammelte Karten', 'Collected cards')} />
      {error && <p className="kit-alert is-soft">{t('Stand nicht abrufbar: ', 'Progress unavailable: ')}{error}</p>}
      <Check
        of={[hunting, (on) => patch(on ? { huntPacksCards: true, numberOfBets: 0, initialBetSize: lowest, betSize: lowest } : { huntPacksCards: false })]}
        label={t('Spielen, bis alle Karten da sind', 'Play until all cards are found')}
        disabled={disabled}
      />
      {hunting && <p>{t(`Der Einsatz steht dabei fest auf ${lowest} ${unit}.`, `The stake stays at ${lowest} ${unit} for this.`)}</p>}
      <label className="pult-set-field">
        <span>{t('Kennung des Packs', 'Pack identifier')}</span>
        <input type="text" value={o.casesIdentifier ?? ''} placeholder={t('leer = automatisch', 'empty = automatic')} disabled={disabled} onChange={(event) => patch({ casesIdentifier: event.target.value })} />
      </label>
    </>
  )
}
