import { useMemo, useState } from 'react'
import { useT } from '../../../../i18n/useT'
import { Check, CurrencyPick, Num, Row } from '../../../Pult/kit'
import { CURRENCY_GROUPS, EU_CURRENCIES } from '../../constants/currencies'

/** Rechte Spalte der Jagd. `field(name)` gibt Wert und Setter einer gespeicherten Einstellung. */
export function HunterSettings({ field, isEu, auto, lean, canStop, maxParallel, onStart, onStop, slots, onCreateOwn, presets, onSavePreset, onLoadPreset, onDeletePreset, onDefaults, onExport, onReset }) {
  const t = useT()
  const off = t('aus', 'off')
  const [source, setSource] = field('sourceCurrency')
  const [, setTarget] = field('targetCurrency')
  const crypto = { label: t('Krypto', 'Crypto'), options: CURRENCY_GROUPS.crypto }
  const fiat = { label: 'Fiat', options: CURRENCY_GROUPS.fiat }

  return (
    <aside className="kit-panel kit-side pult-settings">
      <div className="kit-go">
        <button type="button" className="pult-btn is-primary" disabled={auto} onClick={onStart}>{auto ? t('Jagd läuft', 'Hunt running') : t('Jagd starten', 'Start hunt')}</button>
        <button type="button" className={`pult-btn${canStop ? ' is-hot' : ''}`} disabled={!canStop} onClick={onStop}>{t('Alles stoppen', 'Stop all')}</button>
      </div>
      <p className="kit-note">{t('Lädt alle zwei Minuten neue Challenges, reiht passende ein und spielt sie, bis das Ziel erreicht ist.', 'Loads new challenges every two minutes, queues matching ones and plays them until the target is hit.')}</p>

      <section>
        <h3>{t('Welche Challenges', 'Which challenges')}</h3>
        <Row label={t('Mindesteinsatz ab', 'Minimum stake from')} unit="$"><Num of={field('minMinBet')} decimals label={t('Mindesteinsatz ab in Dollar', 'Minimum stake from in dollars')} /></Row>
        <Row label={t('Mindesteinsatz bis', 'Minimum stake up to')} unit="$"><Num of={field('maxMinBet')} decimals label={t('Mindesteinsatz bis in Dollar', 'Minimum stake up to in dollars')} /></Row>
        <Row label={t('Preis ab', 'Prize from')} unit="$"><Num of={field('minPrizeUsd')} decimals label={t('Preis ab in Dollar', 'Prize from in dollars')} /></Row>
      </section>

      <section>
        <h3>{t('Währung', 'Currency')}</h3>
        {isEu ? (
          <CurrencyPick of={[source, (value) => { setSource(value); setTarget(value) }]} groups={[{ label: 'Stake.eu', options: EU_CURRENCIES }]} label={t('Guthaben', 'Balance')} />
        ) : (
          <>
            <CurrencyPick of={field('sourceCurrency')} groups={[crypto]} label={t('Guthaben', 'Balance')} />
            <Check of={field('autoOptimalTargetCurrency')} label={t('Günstigste Spielwährung suchen', 'Find the cheapest game currency')} title={t('Öffnet den Slot in jeder Währung und nimmt die mit dem kleinsten passenden Einsatz.', 'Opens the slot in every currency and picks the one with the lowest matching stake.')} />
            {!field('autoOptimalTargetCurrency')[0] && <CurrencyPick of={field('targetCurrency')} groups={[fiat, crypto]} label={t('Spielwährung', 'Game currency')} />}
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
        <Row label={t('Gleichzeitige Läufe', 'Runs at the same time')}><Num late of={field('maxParallel')} min={1} max={maxParallel} label={t('Gleichzeitige Läufe', 'Runs at the same time')} /></Row>
        <Row label={t('Seed wechseln alle', 'Change seed every')} unit="Spins" title={t('Nur bei Slots, die direkt bei Stake laufen.', 'Only for slots that run directly on Stake.')}><Num late of={field('seedEvery')} max={100000} placeholder={off} label={t('Seed wechseln nach Spins', 'Change seed after spins')} /></Row>
        <Check of={lean} label={t('Sparsam zeichnen', 'Draw less')} title={t('Ohne Verlauf und Spin-Liste, die Zahlen kommen alle zwei Sekunden. Hilft bei vielen Läufen.', 'Without chart and spin list, numbers update every two seconds. Helps with many runs.')} />
      </section>

      <details>
        <summary>{t('Eigene Challenge', 'Own challenge')}</summary>
        <OwnChallenge slots={slots} onCreate={onCreateOwn} />
      </details>

      <details>
        <summary>{t('Gespeicherte Einstellungen', 'Saved settings')}{presets.length > 0 && <span>{presets.length}</span>}</summary>
        <Presets presets={presets} onSave={onSavePreset} onLoad={onLoadPreset} onDelete={onDeletePreset} />
        <button type="button" className="kit-link" onClick={onDefaults}>{t('Standardwerte einsetzen', 'Use default values')}</button>
      </details>

      <details>
        <summary>{t('Sitzung', 'Session')}</summary>
        <div className="kit-go">
          <button type="button" className="pult-btn is-quiet" onClick={onExport}>{t('Spins exportieren', 'Export spins')}</button>
          <button type="button" className="pult-btn is-quiet" onClick={onReset}>{t('Zurücksetzen', 'Reset')}</button>
        </div>
        <p className="kit-note">{t('Zurücksetzen stoppt alles und leert Läufe, Warteschlange und Ergebnis.', 'Reset stops everything and clears runs, queue and result.')}</p>
      </details>
    </aside>
  )
}

function OwnChallenge({ slots, onCreate }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const [slug, setSlug] = useState('')
  const [target, setTarget] = useState(10)
  const [stake, setStake] = useState(0.1)
  const options = useMemo(() => {
    const q = search.trim().toLowerCase()
    return slots
      .filter((slot) => !q || `${slot.name || ''} ${slot.slug}`.toLowerCase().includes(q))
      .sort((a, b) => String(a.name || a.slug).localeCompare(String(b.name || b.slug)))
      .slice(0, 200)
  }, [slots, search])
  const chosen = options.some((slot) => slot.slug === slug) ? slug : search.trim() && options.length ? options[0].slug : ''

  return (
    <>
      <label className="pult-set-field"><span>{t('Slot suchen', 'Search slot')}</span><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <label className="pult-set-field">
        <span>Slot</span>
        <select value={chosen} onChange={(e) => setSlug(e.target.value)}>
          <option value="">{t('Bitte wählen', 'Please choose')}</option>
          {options.map((slot) => <option key={slot.slug} value={slot.slug}>{slot.name || slot.slug}</option>)}
        </select>
      </label>
      <Row label={t('Ziel', 'Target')} unit="×"><Num of={[target, setTarget]} min={1.1} decimals label={t('Ziel als Multiplikator', 'Target multiplier')} /></Row>
      <Row label={t('Mindesteinsatz', 'Minimum stake')} unit="$"><Num of={[stake, setStake]} min={0.01} decimals label={t('Mindesteinsatz in Dollar', 'Minimum stake in dollars')} /></Row>
      <button type="button" className="pult-btn is-quiet" disabled={!chosen} onClick={() => onCreate({ slug: chosen, target, stake })}>{t('Anlegen und einreihen', 'Create and queue')}</button>
    </>
  )
}

function Presets({ presets, onSave, onLoad, onDelete }) {
  const t = useT()
  const [name, setName] = useState('')
  return (
    <>
      {presets.length > 0 && (
        <ul className="kit-saved">
          {presets.map((preset) => (
            <li key={preset.id}>
              <button type="button" className="kit-link" onClick={() => onLoad(preset)}>{preset.name}</button>
              <button type="button" className="pult-icon-btn" aria-label={t(`${preset.name} löschen`, `Delete ${preset.name}`)} onClick={() => onDelete(preset.id)}>×</button>
            </li>
          ))}
        </ul>
      )}
      <form className="kit-go" onSubmit={(e) => { e.preventDefault(); onSave(name.trim()); setName('') }}>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label={t('Name der Einstellungen', 'Name of the settings')} />
        <button type="submit" className="pult-btn is-quiet" disabled={!name.trim()}>{t('Speichern', 'Save')}</button>
      </form>
    </>
  )
}
