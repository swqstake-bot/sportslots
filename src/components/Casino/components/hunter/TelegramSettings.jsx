import { useT } from '../../../../i18n/useT'
import { Check, CurrencyPick, Num, Row } from '../../../Pult/kit'
import { CURRENCY_GROUPS, EU_CURRENCIES } from '../../constants/currencies'

const MAX_PARALLEL = 24

/** Rechte Spalte der Telegram-Jagd. `field(name)` gibt Wert und Setter einer gespeicherten Einstellung. */
export function TelegramSettings({ field, isEu, wallet, play, auto, canStop, onStart, onStop, onReset }) {
  const t = useT()
  const off = t('aus', 'off')
  const crypto = { label: t('Krypto', 'Crypto'), options: CURRENCY_GROUPS.crypto }
  const fiat = { label: 'Fiat', options: CURRENCY_GROUPS.fiat }
  const [, setSource] = field('sourceCurrency')
  const [, setTarget] = field('targetCurrency')
  const [identifier, setIdentifier] = field('casesIdentifier')
  const [difficulty, setDifficulty] = field('casesDifficulty')
  const levels = { easy: t('Leicht', 'Easy'), medium: t('Mittel', 'Medium'), hard: t('Schwer', 'Hard'), expert: t('Experte', 'Expert') }

  return (
    <aside className="kit-panel kit-side pult-settings">
      <div className="kit-go">
        <button type="button" className="pult-btn is-primary" disabled={auto} onClick={onStart}>{auto ? t('Jagd läuft', 'Hunt running') : t('Jagd starten', 'Start hunt')}</button>
        <button type="button" className={`pult-btn${canStop ? ' is-hot' : ''}`} disabled={!canStop} onClick={onStop}>{t('Alles stoppen', 'Stop all')}</button>
      </div>
      <p className="kit-note">{t('Spielt die Warteschlange und alles, was neu dazukommt, bis das Ziel erreicht ist.', 'Plays the queue and everything that is added, until the target is hit.')}</p>

      <section>
        <h3>{t('Einsatz', 'Stake')}</h3>
        <Row label={t('Ohne Angabe', 'If not given')} unit="$" title={t('Gilt, wenn die Nachricht keinen Mindesteinsatz nennt.', 'Used when the message gives no minimum stake.')}><Num of={field('fallbackStake')} min={0.01} max={1000} decimals label={t('Einsatz ohne Angabe in Dollar', 'Stake if not given in dollars')} /></Row>
        <Row label={t('Höchstens', 'At most')} unit="$" title={t('Nachrichten, die mehr verlangen, werden übersprungen.', 'Messages that require more are skipped.')}><Num late of={field('maxStake')} min={0.01} max={1000} decimals label={t('Höchster Einsatz in Dollar', 'Highest stake in dollars')} /></Row>
      </section>

      <section>
        <h3>{t('Währung', 'Currency')}</h3>
        {isEu ? (
          <CurrencyPick of={[wallet, setSource]} groups={[{ label: 'Stake.eu', options: EU_CURRENCIES }]} label={t('Guthaben', 'Balance')} />
        ) : (
          <>
            <CurrencyPick of={[wallet, setSource]} groups={[crypto]} label={t('Guthaben', 'Balance')} />
            <Check of={field('autoOptimalTargetCurrency')} label={t('Günstigste Spielwährung suchen', 'Find the cheapest game currency')} title={t('Öffnet den Slot in jeder Währung und nimmt die mit dem kleinsten passenden Einsatz.', 'Opens the slot in every currency and picks the one with the lowest matching stake.')} />
            {!field('autoOptimalTargetCurrency')[0] && <CurrencyPick of={[play, setTarget]} groups={[fiat, crypto]} label={t('Spielwährung', 'Game currency')} />}
          </>
        )}
      </section>

      <section>
        <h3>{t('Stoppen', 'Stop')}</h3>
        <Row label={t('Bei Verlust', 'At a loss of')} unit="$"><Num late of={field('stopLoss')} decimals placeholder={off} label={t('Bei Verlust in Dollar', 'At a loss of in dollars')} /></Row>
        <Row label={t('Bei Gewinn', 'At a profit of')} unit="$"><Num late of={field('stopProfit')} decimals placeholder={off} label={t('Bei Gewinn in Dollar', 'At a profit of in dollars')} /></Row>
        <p className="kit-note">{t('Zählt das Ergebnis aller Läufe seit dem letzten Zurücksetzen.', 'Counts the result of all runs since the last reset.')}</p>
      </section>

      <section>
        <h3>{t('Ablauf', 'Process')}</h3>
        <Row label={t('Gleichzeitige Läufe', 'Runs at the same time')}><Num late of={field('maxParallel')} min={1} max={MAX_PARALLEL} label={t('Gleichzeitige Läufe', 'Runs at the same time')} /></Row>
      </section>

      <details>
        <summary>{t('Packs und Cases', 'Packs and cases')}</summary>
        <label className="pult-set-field"><span>Identifier</span><input type="text" value={identifier} spellCheck={false} autoComplete="off" onChange={(e) => setIdentifier(e.target.value)} /></label>
        <p className="kit-note">{t('Steht in der Netzwerkanzeige des Browsers bei der Anfrage „casesBet“ unter den Variablen.', 'Shown in the network view of the browser, in the variables of the “casesBet” request.')}</p>
        <label className="pult-set-field">
          <span>{t('Schwierigkeit', 'Difficulty')}</span>
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>{Object.entries(levels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        </label>
        <Check of={field('casesChain')} label={t('Bet-ID als nächsten Identifier nutzen', 'Use the bet ID as the next identifier')} />
      </details>

      <details>
        <summary>{t('Sitzung', 'Session')}</summary>
        <div className="kit-go"><button type="button" className="pult-btn is-quiet" onClick={onReset}>{t('Zurücksetzen', 'Reset')}</button></div>
        <p className="kit-note">{t('Stoppt alles und leert Läufe, Warteschlange und Ergebnis.', 'Stops everything and clears runs, queue and result.')}</p>
      </details>
    </aside>
  )
}
