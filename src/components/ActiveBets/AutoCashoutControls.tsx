import { useShallow } from 'zustand/react/shallow'
import { useT } from '../../i18n/useT'
import { useAutoCashoutStore } from '../../store/autoCashoutStore'
import { isRuleActive } from '../../utils/autoCashoutRule'
import { Check, Num, Pick, Row } from '../Pult/kit'
import { formatClock, formatCount } from '../Pult/pultFormat'

/** Zahlt Scheine aus, sobald das Angebot hoch genug ist. Prüft im Hintergrund, auch wenn diese Seite zu ist. */
export function AutoCashoutControls() {
  const t = useT()
  const rule = useAutoCashoutStore(useShallow((s) => s))
  const { enabled, mode, update } = rule
  const numeric = (name: 'maxOpenLegs' | 'minFairPct') => [String(rule[name] || 0), (value: string) => update({ [name]: Number(value) || 0 })] as const
  return (
    <section className="kit-panel pult-settings">
      <section>
        <h3>{t('Automatisch auszahlen', 'Cash out automatically')}</h3>
        <Check of={[enabled, rule.setEnabled]} label={t('Eingeschaltet', 'Switched on')} />
        <Pick of={[mode, (value) => update({ mode: value })]} label={t('Ziel als', 'Target as')} options={[['usd', t('Betrag', 'Amount')], ['multiple', t('Vielfaches des Einsatzes', 'Multiple of the stake')]]} />
        {mode === 'multiple'
          ? <Row label={t('Ab', 'From')} unit="×"><Num late of={[rule.targetMultiple, (targetMultiple) => update({ targetMultiple })]} min={1.01} decimals label={t('Ab diesem Vielfachen des Einsatzes', 'From this multiple of the stake')} /></Row>
          : <Row label={t('Ab', 'From')} unit="$"><Num late of={[rule.targetUsd, (targetUsd) => update({ targetUsd })]} min={0.01} decimals label={t('Ab diesem Betrag in Dollar', 'From this amount in dollars')} /></Row>}
        <Pick of={numeric('maxOpenLegs')} label={t('Offene Tipps', 'Open legs')} options={[['0', t('egal', 'any')], ['1', t('höchstens 1', 'at most 1')], ['2', t('höchstens 2', 'at most 2')], ['3', t('höchstens 3', 'at most 3')]]} />
        <Pick of={numeric('minFairPct')} label={t('Angebot gegenüber dem fairen Wert', 'Offer compared to fair value')} options={[['0', t('egal', 'any')], ...['85', '90', '95', '100'].map((share) => [share, t(`mindestens ${share} %`, `at least ${share}%`)] as const)]} />
        {enabled && !isRuleActive(rule) && <p className="kit-alert">{t('Ohne Ziel wird nichts ausgezahlt.', 'Nothing is cashed out without a target.')}</p>}
        <p className="kit-note">
          {t('Prüft jede Minute, solange die App läuft.', 'Checks every minute while the app is running.')}
          {enabled && rule.lastRunAt != null && ` ${t(`Zuletzt ${formatClock(rule.lastRunAt)}: ${formatCount(rule.lastCheckedCount)} geprüft, bisher ${formatCount(rule.cashedCount)} ausgezahlt.`, `Last at ${formatClock(rule.lastRunAt)}: ${formatCount(rule.lastCheckedCount)} checked, ${formatCount(rule.cashedCount)} cashed out so far.`)}`}
        </p>
      </section>
    </section>
  )
}
