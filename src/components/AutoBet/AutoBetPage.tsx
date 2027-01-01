import { useEffect, useState } from 'react'
import { ACTIVE_SPORT_BETS_MAX_TOTAL } from '../../constants/sportsBetLimits'
import { useT } from '../../i18n/useT'
import { useAutoBetStore, type AutoBetSettings } from '../../store/autoBetStore'
import { useCopyBetStore } from '../../store/copyBetStore'
import { useUserStore } from '../../store/userStore'
import { AUTO_BET_UI_STRATEGIES } from '../../utils/autoBetStrategy'
import { MMA_MARKET_TYPE_PRESETS, parseMarketKeywords, toggleExcludeKeyword } from '../../utils/marketKeywordFilter'
import { hasTournamentScope } from '../../utils/tournamentScope'
import { AiProfileComposer } from '../AI/AiProfileComposer'
import { SportsPromotionsPanel } from '../AI/SportsPromotionsPanel'
import { Check, Fact, Field, Num, Pick, Row, type Setting } from '../Pult/kit'
import { formatAmount, formatCount, formatUsd } from '../Pult/pultFormat'
import type { Sport } from './AutoBetView'
import { ProfilesPanel } from './ProfilesPanel'
import { strategyText } from './sportText'
import { TournamentEventPickFields } from './TournamentEventPickFields'

export function AutoBetPage({ sports, onSport }: { sports: Sport[]; onSport: (slug: string) => void }) {
  const t = useT()
  const settings = useAutoBetStore((s) => s.settings)
  const update = useAutoBetStore((s) => s.updateSettings)
  const field = <K extends keyof AutoBetSettings>(name: K): Setting<NonNullable<AutoBetSettings[K]>> => [settings[name] as NonNullable<AutoBetSettings[K]>, (value) => update({ [name]: value })]
  const off = t('aus', 'off')
  const strategy = strategyText(t, settings.strategy)
  const tournament = hasTournamentScope(settings)
  const excluded = parseMarketKeywords(settings.marketExcludeKeywords)
  const propFilters = [settings.marketIncludeKeywords, settings.marketExcludeKeywords, settings.outcomeIncludeKeywords].filter((text) => text?.trim()).length

  return (
    <div className="kit kit-split">
      <div className="kit-main">
        <SessionFacts />

        <section className="kit-panel">
          <div className="kit-head"><h2>{t('Welche Spiele', 'Which events')}</h2></div>
          <div className="kit-form">
            <Pick of={[settings.sportSlug, onSport]} label={t('Sportart', 'Sport')} options={[['all', t('Alle', 'All')], ['starting_soon', t('Beginnt bald', 'Starting soon')], ...sports.map((sport) => [sport.slug, sport.name] as const)]} />
            <Pick of={field('gameType')} label={t('Zeitpunkt', 'When')} options={[['upcoming', t('Vor dem Anstoß', 'Before kickoff')], ['live', 'Live'], ['all', t('Beides', 'Both')]]} />
            <Field label={t('Anstoß spätestens am', 'Kickoff no later than')}>
              <input type="date" value={settings.maxKickoffDate || ''} disabled={settings.onlyToday} onChange={(e) => update({ maxKickoffDate: e.target.value })} />
            </Field>
            <Field label={t('Nur mit diesen Namen', 'Only with these names')} title={t('Mehrere mit Komma trennen', 'Separate several with commas')}>
              <input type="text" value={settings.eventFilter || ''} disabled={tournament} placeholder={t('alle Spiele', 'all events')} onChange={(e) => update({ eventFilter: e.target.value })} />
            </Field>
            <Field label={t('Spiele je Suchlauf', 'Events per scan')}><Num of={[settings.scanLimit || 50, (value) => update({ scanLimit: value })]} min={10} max={9999} label={t('Spiele je Suchlauf', 'Events per scan')} /></Field>
          </div>
          <div className="kit-ticks">
            <Check of={[settings.onlyToday, (on) => update(on ? { onlyToday: true, maxKickoffDate: '' } : { onlyToday: false })]} label={t('Nur heute', 'Only today')} />
            <Check of={field('ignoreLiveGames')} label={t('Laufende Spiele auslassen', 'Skip live events')} />
          </div>
          <details open={tournament}>
            <summary>{t('Nur ein Turnier', 'One tournament only')}</summary>
            <TournamentEventPickFields settings={settings} update={update} sports={sports} />
            <Check of={field('fillUpEventMaxLegs')} disabled={!tournament} label={t('Jeder Schein nimmt so viele Spiele des Turniers wie möglich', 'Each slip takes as many events of the tournament as possible')} />
          </details>
        </section>

        <section className="kit-panel">
          <div className="kit-head"><h2>{t('Welche Tipps', 'Which picks')}</h2></div>
          <div className="kit-form">
            <Pick of={field('strategy')} label={t('Strategie', 'Strategy')} options={AUTO_BET_UI_STRATEGIES.map((id) => [id, strategyText(t, id).name] as const)} />
            <Field label={t('Quote ab', 'Odds from')}><Num of={field('minOdds')} min={1.01} decimals label={t('Quote ab', 'Odds from')} /></Field>
            <Field label={t('Quote bis', 'Odds up to')}><Num of={field('maxOdds')} min={1.01} decimals label={t('Quote bis', 'Odds up to')} /></Field>
            <Field label={t('Tipps je Schein ab', 'Legs per slip from')}><Num of={field('minLegs')} min={1} label={t('Tipps je Schein ab', 'Legs per slip from')} /></Field>
            <Field label={t('Tipps je Schein bis', 'Legs per slip up to')}><Num of={field('maxLegs')} min={1} label={t('Tipps je Schein bis', 'Legs per slip up to')} /></Field>
            <p className="kit-note">{strategy.info}</p>
          </div>
          {settings.minOdds > settings.maxOdds && <p className="kit-alert">{t('„Quote ab“ ist größer als „Quote bis“. So passt kein Tipp.', '“Odds from” is higher than “Odds up to”. No pick can match.')}</p>}
          {settings.minLegs > settings.maxLegs && <p className="kit-alert">{t('„Tipps ab“ ist größer als „Tipps bis“.', '“Legs from” is higher than “Legs up to”.')}</p>}
          <details>
            <summary>{t('Spielerwetten filtern', 'Filter player props')}{propFilters > 0 && ` (${propFilters})`}</summary>
            <div className="kit-form">
              <Field label={t('Markt muss enthalten', 'Market must contain')}><input type="text" value={settings.marketIncludeKeywords || ''} placeholder={t('alle Märkte', 'all markets')} onChange={(e) => update({ marketIncludeKeywords: e.target.value })} /></Field>
              <Field label={t('Markt darf nicht enthalten', 'Market must not contain')}><input type="text" value={settings.marketExcludeKeywords || ''} placeholder={t('nichts ausgeschlossen', 'nothing excluded')} onChange={(e) => update({ marketExcludeKeywords: e.target.value })} /></Field>
              <Field label={t('Tipp muss enthalten', 'Pick must contain')}><input type="text" value={settings.outcomeIncludeKeywords || ''} placeholder="over, über" onChange={(e) => update({ outcomeIncludeKeywords: e.target.value })} /></Field>
            </div>
            <div className="kit-ticks" aria-label={t('Kampfsport-Märkte', 'Fight markets')}>
              {MMA_MARKET_TYPE_PRESETS.map((preset) => (
                <Check key={preset.id} of={[!excluded.includes(preset.keyword), (on) => update({ marketExcludeKeywords: toggleExcludeKeyword(settings.marketExcludeKeywords, preset.keyword, on) })]} label={preset.label} />
              ))}
            </div>
          </details>
        </section>

        <AiProfileComposer sports={sports} />
        <SportsPromotionsPanel sports={sports} />
      </div>

      <aside className="kit-panel kit-side pult-settings">
        <StartStop dryRun={settings.dryRun} />

        <section>
          <h3>{t('Einsatz', 'Stake')}</h3>
          <StakeFields field={field} settings={settings} />
        </section>

        <section>
          <h3>{t('Stoppen', 'Stop')}</h3>
          <Row label={t('Nach Scheinen', 'After slips')}><Num of={field('numberOfBets')} min={1} disabled={settings.fillUp} label={t('Nach so vielen Scheinen', 'After this many slips')} /></Row>
          <Row label={t('Bei Verlust', 'At a loss of')} unit="$"><Num late of={field('stopLossUsd')} decimals placeholder={off} label={t('Bei Verlust in Dollar', 'At a loss of in dollars')} /></Row>
          <Row label={t('Bei Gewinn', 'At a profit of')} unit="$"><Num late of={field('takeProfitUsd')} decimals placeholder={off} label={t('Bei Gewinn in Dollar', 'At a profit of in dollars')} /></Row>
          <Row label={t('Einsatz je Sitzung', 'Stake per session')} unit="$"><Num late of={field('sessionMaxInvestUsd')} decimals placeholder={off} label={t('Höchster Einsatz je Sitzung in Dollar', 'Highest stake per session in dollars')} /></Row>
          <Row label={t('Einsatz je Tag', 'Stake per day')} unit="$"><Num late of={field('dailyStakeLimitUsd')} decimals placeholder={off} label={t('Höchster Einsatz je Tag in Dollar', 'Highest stake per day in dollars')} /></Row>
          <p className="kit-note">{t('Gewinn und Verlust zählen nur abgerechnete Scheine dieser Sitzung.', 'Profit and loss only count settled slips of this session.')}</p>
        </section>

        <section>
          <h3>{t('Ablauf', 'Process')}</h3>
          <Check of={field('dryRun')} label={t('Nur üben, nichts setzen', 'Practice only, place nothing')} title={t('Baut Scheine und schreibt sie ins Protokoll.', 'Builds slips and writes them to the activity log.')} />
          <Check of={field('fillUp')} label={t(`Immer auf ${ACTIVE_SPORT_BETS_MAX_TOTAL} offene auffüllen`, `Always fill up to ${ACTIVE_SPORT_BETS_MAX_TOTAL} open`)} title={t('Läuft weiter, auch wenn die Anzahl der Scheine erreicht ist.', 'Keeps running even when the number of slips is reached.')} />
          <Check of={[settings.oddsChange !== 'none', (on) => update({ oddsChange: on ? 'any' : 'none' })]} label={t('Geänderte Quoten annehmen', 'Accept changed odds')} />
          <Row label={t('Scheine je Tipp', 'Slips per pick')} title={t('So viele offene Scheine dürfen denselben Tipp enthalten.', 'This many open slips may contain the same pick.')}><Num of={field('maxSlipsPerOutcome')} placeholder={t('beliebig', 'any')} label={t('Höchstens so viele Scheine je Tipp', 'At most this many slips per pick')} /></Row>
        </section>

        <section>
          <h3>Stake Shield</h3>
          <Check of={[settings.stakeShield.enabled, (enabled) => update({ stakeShield: { ...settings.stakeShield, enabled } })]} label={t('Scheine absichern', 'Protect slips')} />
          {settings.stakeShield.enabled && (
            <>
              <Row label={t('Tipps dürfen verlieren', 'Legs that may lose')}><Num of={[settings.stakeShield.legsThatCanLose || 1, (legsThatCanLose) => update({ stakeShield: { ...settings.stakeShield, legsThatCanLose } })]} min={1} max={5} label={t('So viele Tipps dürfen verlieren', 'This many legs may lose')} /></Row>
              <Check of={[settings.stakeShield.strictMode, (strictMode) => update({ stakeShield: { ...settings.stakeShield, strictMode } })]} label={t('Ohne Shield gar nicht setzen', 'Do not bet without shield')} />
            </>
          )}
          <Check of={field('coverWithShield')} label={t('Jeden Schein zusätzlich mit Shield', 'Every slip again with shield')} title={t('Setzt jeden Schein ein zweites Mal, diesmal mit Shield. Der Einsatz verdoppelt sich.', 'Places every slip a second time, this time with shield. The stake doubles.')} />
        </section>

        <ProfilesPanel mode="autobet" />
      </aside>
    </div>
  )
}

/** Fragt nach, wenn der andere Sport-Bot schon läuft: beide setzen vom selben Guthaben. */
export function confirmAlongside(question: string, otherRunning: boolean): boolean {
  return !otherRunning || window.confirm(question)
}

function StartStop({ dryRun }: { dryRun: boolean }) {
  const t = useT()
  const running = useAutoBetStore((s) => s.isRunning)
  const start = useAutoBetStore((s) => s.start)
  const stop = useAutoBetStore((s) => s.stop)
  const copyRunning = useCopyBetStore((s) => s.isRunning)
  const onStart = () => {
    if (confirmAlongside(t('Kopieren läuft schon und setzt vom selben Guthaben. AutoBet trotzdem starten?', 'Copy is already running and bets from the same balance. Start AutoBet anyway?'), copyRunning)) start()
  }
  return (
    <>
      <div className="kit-go">
        <button type="button" className="pult-btn is-primary" disabled={running} onClick={onStart}>{running ? t('AutoBet läuft', 'AutoBet running') : dryRun ? t('Übung starten', 'Start practice') : t('AutoBet starten', 'Start AutoBet')}</button>
        <button type="button" className={`pult-btn${running ? ' is-hot' : ''}`} disabled={!running} onClick={stop}>{t('Stoppen', 'Stop')}</button>
      </div>
      <p className="kit-note">{t('Dieselbe Kombination wird nie zweimal gesetzt, auch nicht, wenn sie schon offen ist.', 'The same combination is never placed twice, not even if it is already open.')}</p>
    </>
  )
}

/** Guthaben mit Bestand, damit man nicht versehentlich ein leeres wählt. */
export function WalletPick({ of }: { of: Setting<string> }) {
  const t = useT()
  const available = useUserStore((s) => s.availableCurrencies)
  const balances = useUserStore((s) => s.balances)
  const codes = [...new Set([of[0], ...available, ...Object.keys(balances)])]
  const empty = Object.keys(balances).length > 0 && !(balances[of[0].toLowerCase()] > 0)
  return (
    <>
      <Pick of={of} label={t('Guthaben', 'Balance')} options={codes.map((code) => [code, `${code.toUpperCase()}, ${formatAmount(balances[code.toLowerCase()] ?? 0)}`] as const)} />
      {empty && <p className="kit-alert">{t(`In ${of[0].toUpperCase()} liegt nichts. Wähl ein anderes Guthaben.`, `There is nothing in ${of[0].toUpperCase()}. Pick another balance.`)}</p>}
    </>
  )
}

function StakeFields({ field, settings }: { field: <K extends keyof AutoBetSettings>(name: K) => Setting<NonNullable<AutoBetSettings[K]>>; settings: AutoBetSettings }) {
  const t = useT()
  const mode = settings.stakeMode || 'fixed'
  return (
    <>
      <WalletPick of={field('currency')} />
      <Pick of={field('stakeMode')} label={t('Höhe', 'Amount')} options={[['fixed', t('Fester Betrag', 'Fixed amount')], ['balancePct', t('Anteil am Guthaben', 'Share of balance')], ['kelly', t('Nach meinen Ergebnissen (Kelly)', 'From my results (Kelly)')]]} />
      {mode !== 'balancePct' && <Row label={mode === 'kelly' ? t('Ersatz ohne Daten', 'Fallback without data') : t('Je Schein', 'Per slip')} unit="$"><Num of={field('amount')} decimals label={t('Einsatz je Schein in Dollar', 'Stake per slip in dollars')} /></Row>}
      {mode === 'balancePct' && <Row label={t('Je Schein', 'Per slip')} unit="%"><Num of={field('stakeBalancePct')} max={100} decimals label={t('Anteil je Schein in Prozent', 'Share per slip in percent')} /></Row>}
      {mode === 'kelly' && (
        <Pick
          of={[String(settings.kellyFraction), (value) => field('kellyFraction')[1](Number(value) || 0.25)]}
          label={t('Anteil der Kelly-Formel', 'Share of the Kelly formula')}
          options={[['0.1', t('Ein Zehntel, sehr vorsichtig', 'One tenth, very careful')], ['0.25', t('Ein Viertel', 'One quarter')], ['0.5', t('Die Hälfte, riskant', 'Half, risky')]]}
        />
      )}
      {mode !== 'fixed' && (
        <>
          <Row label={t('Mindestens', 'At least')} unit="$"><Num of={field('stakeMinUsd')} decimals label={t('Mindestens in Dollar', 'At least in dollars')} /></Row>
          <Row label={t('Höchstens', 'At most')} unit="$"><Num of={field('stakeMaxUsd')} decimals placeholder={t('offen', 'no cap')} label={t('Höchstens in Dollar', 'At most in dollars')} /></Row>
        </>
      )}
      {mode === 'kelly' && <p className="kit-note">{t('Rechnet mit deiner Trefferquote der letzten 90 Tage bei ähnlichen Quoten. Erst ab 30 abgerechneten Scheinen, vorher gilt der Ersatz. Ohne Vorteil wird nur das Minimum gesetzt.', 'Uses your hit rate of the last 90 days at similar odds. Needs 30 settled slips, before that the fallback applies. Without an edge only the minimum is staked.')}</p>}
    </>
  )
}

function SessionFacts() {
  const t = useT()
  const { isRunning, placedCount, skippedCount, scannedCount, investedUsd, lastScanAt } = useAutoBetStore()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!isRunning) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [isRunning])
  if (!isRunning && !scannedCount && !placedCount) return null
  const seconds = lastScanAt ? Math.max(0, Math.floor((now - lastScanAt) / 1000)) : null
  return (
    <section className="kit-panel">
      <dl className="kit-facts">
        <Fact label={t('Gesetzt', 'Placed')}>{formatCount(placedCount)}</Fact>
        <Fact label={t('Einsatz', 'Staked')}>{formatUsd(investedUsd)}</Fact>
        <Fact label={t('Übersprungen', 'Skipped')}>{formatCount(skippedCount)}</Fact>
        <Fact label={t('Geprüfte Spiele', 'Events checked')}>{formatCount(scannedCount)}</Fact>
        {isRunning && seconds !== null && <Fact label={t('Letzter Suchlauf', 'Last scan')}>{t(`vor ${seconds} s`, `${seconds} s ago`)}</Fact>}
      </dl>
    </section>
  )
}
