import type { ReactNode } from 'react'
import { Check, Num, Row, type Setting } from '../../../../Pult/kit'
import { formatFine, formatTimes } from '../../../../Pult/pultFormat'
import { useT, type Translate } from '../../../../../i18n/useT'
import { isGoldCoinCurrency } from '../../../utils/currencyMeta'
import { DEFAULT_PAROLI_WINS, DEFAULT_UNIT_PCT, STRATEGY_PRESET_OPTIONS, isStrategyPresetId, type StrategyPresetId } from '../engine/betProgression'
import { isSequential, isTurboCompatibleGame, MAX_TURBO_MAX_IN_FLIGHT, MIN_TURBO_FIRE_INTERVAL_MS } from '../engine/turboConfig'
import GameSettings from '../games/GameSettings'
import { clampLimboMultiplier, clampMultiplier, diceWinChance, multiplierFromWinChance, multiplierToRollUnder } from '../games/targetMath'
import { gameUsesMultiplierStrategy } from '../registry/gameApiSchema'
import {
  DEFAULT_WORKBENCH_OPTIONS,
  computeComboMultiplier,
  createHuntMoonshotPreset,
  recalculateComboBetSizes,
  type ComboPart,
  type ConditionBlock,
  type ConditionIfType,
  type ConditionThenType,
  type OriginalsWorkbenchOptions,
} from '../schema/workbenchOptions'
import SavedStrategies from './SavedStrategies'
import type { WorkbenchSettings } from './workbenchStorage'

type Options = OriginalsWorkbenchOptions
type KeysOf<T> = { [K in keyof Options]-?: NonNullable<Options[K]> extends T ? K : never }[keyof Options]

export interface OriginalsSettingsProps {
  gameSlug: string
  options: Options
  onChange: (next: Options) => void
  currency: string
  settings: WorkbenchSettings
  onSettings: (partial: Partial<WorkbenchSettings>) => void
  disabled: boolean
}

/** Zusammengehörige Einstellungen; zugeklappt steht rechts, was eingestellt ist. */
function Group({ title, state, open, children }: { title: string; state?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open}>
      <summary>{title}{state && <span>{state}</span>}</summary>
      {children}
    </details>
  )
}

export default function OriginalsSettings({ gameSlug, options, onChange, currency, settings: run, onSettings, disabled }: OriginalsSettingsProps) {
  const t = useT()
  const o: Options = { ...DEFAULT_WORKBENCH_OPTIONS, ...options }
  const patch = (partial: Partial<Options>) => onChange({ ...o, ...partial })
  const num = (key: KeysOf<number>): Setting<number> => [Number(o[key]) || 0, (value) => patch({ [key]: value })]
  const flag = (key: KeysOf<boolean>): Setting<boolean> => [Boolean(o[key]), (value) => patch({ [key]: value })]
  const unit = isGoldCoinCurrency(currency) ? currency.toUpperCase() : '$'

  /** Häkchen plus Zahl. Beim Einschalten ohne Wert gilt der Vorschlag. */
  const limit = (label: string, on: KeysOf<boolean>, value: KeysOf<number>, start: number, suffix?: string, decimals = false) => (
    <Check
      of={[Boolean(o[on]), (checked) => patch({ [on]: checked, ...(checked && !o[value] ? { [value]: start } : null) })]}
      label={label}
      disabled={disabled}
    >
      {o[on] && <><Num of={num(value)} decimals={decimals} label={label} disabled={disabled} />{suffix && <small>{suffix}</small>}</>}
    </Check>
  )
  /** Grenze, bei der 0 „aus“ bedeutet. */
  const cap = (label: string, key: KeysOf<number>, suffix: string, title?: string) => (
    <Row label={label} unit={suffix} title={title}>
      <Num of={num(key)} decimals label={label} placeholder={t('aus', 'off')} disabled={disabled} />
    </Row>
  )

  const isDice = gameSlug === 'dice'
  const hasTarget = gameUsesMultiplierStrategy(gameSlug)
  const preset: StrategyPresetId = isStrategyPresetId(o.strategyPreset) ? o.strategyPreset : 'custom'
  const chain = o.onWin === 'b2b' && preset === 'custom'
  const stops = [o.stopOnProfit, o.stopOnLoss, o.stopOnDrawdown, o.stopOnTotalWagered].filter((value) => Number(value) > 0).length
  const rules = o.conditionBlocks?.length ?? 0
  const turboReady = isTurboCompatibleGame(gameSlug)
  const turbo = turboReady && run.turboMode

  return (
    <>
      <section>
        <h3>{t('Einsatz', 'Stake')}</h3>
        <Row label={t('Grundeinsatz', 'Base stake')} unit={unit}>
          <Num of={[o.initialBetSize ?? o.betSize ?? 0.01, (value) => patch({ initialBetSize: value, betSize: value })]} decimals label={t('Grundeinsatz', 'Base stake')} disabled={disabled} />
        </Row>
        <Row label={t('Anzahl Einsätze', 'Number of bets')}>
          <Num of={num('numberOfBets')} label={t('Anzahl Einsätze', 'Number of bets')} placeholder={t('ohne Ende', 'endless')} disabled={disabled} />
        </Row>
      </section>

      <section>
        <h3>{hasTarget ? t('Ziel', 'Target') : t('Spiel', 'Game')}</h3>
        {hasTarget
          ? <Target gameSlug={gameSlug} options={o} patch={patch} disabled={disabled} t={t} />
          : <GameSettings slug={gameSlug} options={o} patch={patch} disabled={disabled} currency={currency} />}
      </section>

      <section>
        <h3>{t('Nach jedem Einsatz', 'After every bet')}</h3>
        <label className="pult-set-field">
          <span>{t('Strategie', 'Strategy')}</span>
          <select
            value={preset}
            disabled={disabled}
            onChange={(event) => {
              const next = event.target.value as StrategyPresetId
              // Eine Vorlage bestimmt den Einsatz allein, übrig gebliebene Regeln dürfen nicht dazwischenfunken.
              patch(next === 'custom' ? { strategyPreset: next } : { strategyPreset: next, onWin: 'reset', onLoss: 'reset', increaseOnWin: 0, increaseOnLoss: 0 })
            }}
          >
            {STRATEGY_PRESET_OPTIONS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
          </select>
        </label>
        {preset !== 'custom' && <p>{STRATEGY_PRESET_OPTIONS.find((entry) => entry.value === preset)?.hint}</p>}
        {preset === 'paroli' && (
          <Row label={t('Zurück nach Gewinnen', 'Back after wins')}>
            <Num of={[o.strategyParoliWins ?? DEFAULT_PAROLI_WINS, (value) => patch({ strategyParoliWins: value })]} min={1} label={t('Zurück nach Gewinnen', 'Back after wins')} disabled={disabled} />
          </Row>
        )}
        {preset === 'dalembert' && (
          <Row label={t('Eine Einheit', 'One unit')} unit={t('% vom Grundeinsatz', '% of base')}>
            <Num of={[o.strategyUnitPct ?? DEFAULT_UNIT_PCT, (value) => patch({ strategyUnitPct: value })]} min={0.01} decimals label={t('Eine Einheit in Prozent', 'One unit in percent')} disabled={disabled} />
          </Row>
        )}
        {['martingale', 'anti-martingale', 'dalembert', 'fibonacci'].includes(preset) && (
          <Row label={t('Höchstens Stufen', 'Steps at most')} title={t('Danach geht es zurück zum Grundeinsatz, bei D’Alembert wächst der Einsatz nicht weiter.', 'Afterwards the stake returns to base, with D’Alembert it stops growing.')}>
            <Num of={num('strategyMaxSteps')} label={t('Höchstens Stufen', 'Steps at most')} placeholder={t('ohne', 'none')} disabled={disabled} />
          </Row>
        )}
        {preset === 'custom' && (
          <>
            <Reaction label={t('Nach Gewinn', 'After a win')} of={[String(o.onWin ?? 'reset'), (value) => patch({ onWin: value as Options['onWin'] })]} percent={num('increaseOnWin')} withChain disabled={disabled} t={t} />
            <Reaction label={t('Nach Verlust', 'After a loss')} of={[String(o.onLoss ?? 'reset'), (value) => patch({ onLoss: value as Options['onLoss'] })]} percent={num('increaseOnLoss')} disabled={disabled} t={t} />
          </>
        )}
      </section>

      <section>
        <h3>{t('Stoppen', 'Stop')}</h3>
        {cap(t('Bei Gewinn von', 'At a profit of'), 'stopOnProfit', '$')}
        {cap(t('Bei Verlust von', 'At a loss of'), 'stopOnLoss', '$')}
        {cap(t('Unter dem Höchststand', 'Below the peak'), 'stopOnDrawdown', '$', t('Stoppt, wenn das Ergebnis so weit unter seinem besten Stand liegt.', 'Stops once the result is this far below its best point.'))}
        <Row label={t('Ab Umsatz', 'From wagered')} unit="$">
          <Num of={[Number(o.stopOnTotalWagered ?? o.stopOnWagerAbove) || 0, (value) => patch({ stopOnTotalWagered: value, stopOnWagerAbove: 0 })]} decimals label={t('Ab Umsatz', 'From wagered')} placeholder={t('aus', 'off')} disabled={disabled} />
        </Row>
        {!stops && <p>{t('Ohne Grenze läuft der Bot, bis du stoppst oder das Guthaben leer ist.', 'Without a limit the bot runs until you stop it or the balance is empty.')}</p>}
      </section>

      <section>
        <h3>{t('Tempo', 'Speed')}</h3>
        <Check
          of={[turboReady && run.turboMode, (turboMode) => onSettings({ turboMode })]}
          label={t('Turbo: mehrere Einsätze gleichzeitig', 'Turbo: several bets at once')}
          disabled={disabled || !turboReady}
          title={turboReady ? undefined : t('Für dieses Spiel gibt es keinen Turbo.', 'There is no Turbo for this game.')}
        />
        {turbo && isSequential(o) && (
          <p className="kit-alert is-soft">{t('Mit deinen Einstellungen läuft der Bot trotzdem ohne Turbo, weil sie vom letzten Ergebnis abhängen.', 'With your settings the bot still runs without Turbo, because they depend on the last result.')}</p>
        )}
        {turbo && !isSequential(o) ? (
          <>
            <Row label={t('Höchstens gleichzeitig', 'At most at once')}><Num of={[run.turboMaxInFlight, (turboMaxInFlight) => onSettings({ turboMaxInFlight })]} min={1} max={MAX_TURBO_MAX_IN_FLIGHT} label={t('Höchstens gleichzeitig', 'At most at once')} disabled={disabled} /></Row>
            <Row label={t('Abstand', 'Interval')} unit="ms" title={t(`Empfohlen sind 90 ms, mindestens ${MIN_TURBO_FIRE_INTERVAL_MS} ms. Schneller lehnt Stake einzelne Einsätze ab.`, `90 ms is recommended, at least ${MIN_TURBO_FIRE_INTERVAL_MS} ms. Faster makes Stake reject some bets.`)}>
              <Num of={[run.turboFireIntervalMs, (turboFireIntervalMs) => onSettings({ turboFireIntervalMs })]} min={MIN_TURBO_FIRE_INTERVAL_MS} max={500} step={5} label={t('Abstand in Millisekunden', 'Interval in milliseconds')} disabled={disabled} />
            </Row>
          </>
        ) : (
          <Row label={t('Abstand', 'Interval')} unit="ms">
            <Num of={[run.requestInterval, (requestInterval) => onSettings({ requestInterval })]} step={10} label={t('Abstand in Millisekunden', 'Interval in milliseconds')} placeholder={t('ohne', 'none')} disabled={disabled} />
          </Row>
        )}
      </section>

      <Group title={t('Weitere Stopp-Regeln', 'More stop rules')}>
        {limit(t('Nach Gewinnen in Folge', 'After wins in a row'), 'isStopOnWinStreak', 'stopOnWinStreak', 5)}
        {limit(t('Nach Verlusten in Folge', 'After losses in a row'), 'isStopOnLossStreak', 'stopOnLossStreak', 5)}
        {limit(t('Ab Multiplikator', 'From multiplier'), 'isStopOnMultiplier', 'stopOnMultiplier', 100, '×', true)}
        {isDice && limit(t('Bei genau dieser Zahl', 'On exactly this number'), 'isStopOnExactRoll', 'stopOnExactRoll', 50, undefined, true)}
        {limit(t('Auszahlung über', 'Payout above'), 'isStopOnRTPAbove', 'stopOnRTPAbove', 100, '%', true)}
        {limit(t('Auszahlung unter', 'Payout below'), 'isStopOnRTPBelow', 'stopOnRTPBelow', 90, '%', true)}
        <Check of={flag('stopOnNextWin')} label={t('Vorher noch auf einen Gewinn warten', 'Wait for a win first')} disabled={disabled} title={t('Gilt nicht für die beiden Verlustgrenzen, die stoppen sofort.', 'Does not apply to the two loss limits, they stop at once.')} />
        <h4>{t('Nach Wett-ID', 'By bet ID')}</h4>
        <IdRule label={t('Enthält', 'Contains')} on={flag('isStopIfBetIdContains')} text={[o.stopIfBetIdContains ?? '', (value) => patch({ stopIfBetIdContains: value })]} example="11, 22, 33" disabled={disabled} />
        <IdRule label={t('Endet auf', 'Ends with')} on={flag('isStopIfBetIdEndsOn')} text={[o.stopIfBetIdEndsOn ?? '', (value) => patch({ stopIfBetIdEndsOn: value })]} example="3, 6, 9" disabled={disabled} />
        <IdRule label={t('Letzte 3 Ziffern enthalten', 'Last 3 digits contain')} on={flag('isStopIfLast3BetIdDigitsContain')} text={[o.stopIfLast3BetIdDigitsContain ?? '', (value) => patch({ stopIfLast3BetIdDigitsContain: value })]} example="7, 8, 9" disabled={disabled} />
        <Check of={flag('isStopIfBetIdIs')} label={t('Gerade oder ungerade', 'Even or odd')} disabled={disabled}>
          {o.isStopIfBetIdIs && (
            <select aria-label={t('Gerade oder ungerade', 'Even or odd')} value={o.stopIfBetIdIs ?? 'even'} disabled={disabled} onChange={(event) => patch({ stopIfBetIdIs: event.target.value as 'even' | 'odd' })}>
              <option value="even">{t('gerade', 'even')}</option>
              <option value="odd">{t('ungerade', 'odd')}</option>
            </select>
          )}
        </Check>
      </Group>

      {chain && (
        <Group title={t('Gewinnkette', 'Win chain')} open>
          <p>{t('Jede Zeile wirkt für sich. Der Lauf geht danach weiter.', 'Every line works on its own. The run continues afterwards.')}</p>
          <h4>{t('Auszahlen und neu anfangen', 'Cash out and start over')}</h4>
          {cap(t('Nach Gewinnen', 'After wins'), 'b2bTakeProfitAfterWins', '')}
          {cap(t('Nächster Einsatz ab', 'Next stake from'), 'b2bTakeProfitAtChainMultiplier', t('× erster', '× first'))}
          {cap(t('Kettengewinn ab', 'Chain profit from'), 'b2bTakeProfitChainProfitPct', '%')}
          {cap(t('Kettengewinn ab', 'Chain profit from'), 'b2bTakeProfitChainProfitUsd', '$')}
          <h4>{t('Nur einen Teil sichern', 'Secure only a part')}</h4>
          {cap(t('Anteil', 'Share'), 'b2bSmartTakeProfitPeelPct', '%')}
          {cap(t('Einsatz ab', 'Stake from'), 'b2bSmartTakeProfitAtMulti', t('× Grundeinsatz', '× base'))}
          {cap(t('Kettengewinn ab', 'Chain profit from'), 'b2bSmartTakeProfitAtChainProfitUsd', '$')}
          {cap(t('Kettengewinn ab', 'Chain profit from'), 'b2bSmartTakeProfitAtChainProfitPctOfBase', t('% vom Grundeinsatz', '% of base'))}
          <h4>{t('Grundeinsatz erhöhen', 'Raise the base stake')}</h4>
          {cap(t('Alle', 'Every'), 'b2bEscalateBaseEveryTakeProfits', t('Auszahlungen', 'cash-outs'))}
          {cap(t('Um', 'By'), 'b2bEscalateBasePct', '%')}
          {cap(t('Höchstens', 'At most'), 'b2bMaxBaseBetUsd', '$')}
          <Check of={flag('b2bRotateSeedOnTakeProfit')} label={t('Seed bei Auszahlung wechseln', 'Change seed on cash-out')} disabled={disabled} />
          {limit(t('Ganz stoppen nach Gewinnen', 'Stop the run after wins'), 'isStopOnB2bStreak', 'stopOnB2bStreak', 3)}
          {limit(t('Ganz stoppen ab', 'Stop the run from'), 'isStopOnB2bMultiplierSum', 'stopOnB2bMultiplierSum', 10, '×', true)}
        </Group>
      )}

      <Group title={t('Seed wechseln', 'Change seed')}>
        {limit(t('Nach Spins', 'After bets'), 'isSeedChangeAfterRolls', 'seedChangeAfterRolls', 100)}
        {o.isSeedChangeAfterRolls && cap(t('Einsatz dann erhöhen um', 'Then raise stake by'), 'increaseBetAfterSeedReset', '$')}
        {limit(t('Nach Gewinnen', 'After wins'), 'isSeedChangeAfterWins', 'seedChangeAfterWins', 10)}
        {limit(t('Nach Verlusten', 'After losses'), 'isSeedChangeAfterLosses', 'seedChangeAfterLosses', 10)}
        {limit(t('Nach Gewinnen in Folge', 'After wins in a row'), 'isSeedChangeAfterWinStreak', 'seedChangeAfterWinStreak', 5)}
        {limit(t('Nach Verlusten in Folge', 'After losses in a row'), 'isSeedChangeAfterLossStreak', 'seedChangeAfterLossStreak', 5)}
        {limit(t('Ab Multiplikator', 'From multiplier'), 'isSeedChangeOnMultiplier', 'seedChangeOnMultiplier', 100, '×', true)}
        <Check of={flag('resetSeedOnLoss')} label={t('Nach jedem Verlust', 'After every loss')} disabled={disabled} />
        <label className="pult-set-field">
          <span>{t('Eigener Client-Seed', 'Own client seed')}</span>
          <input type="text" value={run.clientSeed} placeholder={t('leer = zufällig', 'empty = random')} disabled={disabled} onChange={(event) => onSettings({ clientSeed: event.target.value })} />
        </label>
      </Group>

      <Group title={t('Tresor', 'Vault')} state={o.isVaultAllProfits ? t('an', 'on') : undefined}>
        {limit(t('Gewinn einzahlen ab', 'Deposit profit from'), 'isVaultAllProfits', 'vaultProfitsThreshold', 10, '$', true)}
      </Group>

      <Group title={t('Einsatzgrenzen und Vorlauf', 'Stake limits and warm-up')}>
        {cap(t('Nie weniger setzen als', 'Never bet less than'), 'minBetSize', unit)}
        <Row label={t('Nie mehr setzen als', 'Never bet more than')} unit="$">
          <Num of={[run.maxFiatBetSize, (maxFiatBetSize) => onSettings({ maxFiatBetSize })]} decimals label={t('Nie mehr setzen als', 'Never bet more than')} placeholder={t('aus', 'off')} disabled={disabled} />
        </Row>
        <Row label={t('Vorlauf', 'Warm-up')} unit={t('Einsätze', 'bets')}>
          <Num of={num('preRolls')} label={t('Einsätze im Vorlauf', 'Warm-up bets')} placeholder={t('ohne', 'none')} disabled={disabled} />
        </Row>
        {Number(o.preRolls) > 0 && (
          <Row label={t('Einsatz im Vorlauf', 'Warm-up stake')} unit={unit}>
            <Num of={[o.preRollsBetSize ?? o.initialBetSize ?? 0.01, (value) => patch({ preRollsBetSize: value })]} decimals label={t('Einsatz im Vorlauf', 'Warm-up stake')} disabled={disabled} />
          </Row>
        )}
      </Group>

      {isDice && (
        <>
          <Group title={t('Über und unter tauschen', 'Swap over and under')}>
            {limit(t('Nach Spins', 'After bets'), 'isSwitchOverUnderAfterRolls', 'switchOverUnderAfterRolls', 10)}
            {limit(t('Nach Gewinnen', 'After wins'), 'isSwitchOverUnderAfterWins', 'switchOverUnderAfterWins', 5)}
            {limit(t('Nach Verlusten', 'After losses'), 'isSwitchOverUnderAfterLosses', 'switchOverUnderAfterLosses', 5)}
            {limit(t('Nach Gewinnen in Folge', 'After wins in a row'), 'isSwitchOverUnderAfterWinStreak', 'switchOverUnderAfterWinStreak', 3)}
            {limit(t('Nach Verlusten in Folge', 'After losses in a row'), 'isSwitchOverUnderAfterLossStreak', 'switchOverUnderAfterLossStreak', 3)}
          </Group>
          <Group title={t('Wenn-dann-Regeln', 'If-then rules')} state={rules ? String(rules) : undefined} open={rules > 0}>
            <ConditionRules blocks={o.conditionBlocks ?? []} onChange={(conditionBlocks) => patch({ conditionBlocks })} disabled={disabled} t={t} />
          </Group>
        </>
      )}

      <Group title={t('Neustart und Töne', 'Restart and sounds')} state={run.forceRestartBetting ? t('Neustart an', 'Restart on') : undefined}>
        <Check of={[run.forceRestartBetting, (forceRestartBetting) => onSettings({ forceRestartBetting })]} label={t('Nach jedem Ende neu starten', 'Restart after every end')} disabled={disabled} />
        {run.forceRestartBetting && (
          <>
            <p className="kit-alert is-soft">{t('Das gilt auch nach der Verlustgrenze. Nur „Stoppen“ beendet den Lauf ganz.', 'This also applies after the loss limit. Only “Stop” ends the run for good.')}</p>
            <Row label={t('Pause davor', 'Pause before')} unit="s"><Num of={[run.forceRestartDelaySeconds, (forceRestartDelaySeconds) => onSettings({ forceRestartDelaySeconds })]} min={1} max={300} label={t('Pause davor in Sekunden', 'Pause before in seconds')} disabled={disabled} /></Row>
          </>
        )}
        <Row label={t('Wenn Stake bremst, langsamer um', 'When Stake limits, slow down by')} unit="ms"><Num of={[run.requestIntervalRateLimitIncrement, (requestIntervalRateLimitIncrement) => onSettings({ requestIntervalRateLimitIncrement })]} max={500} step={5} label={t('Langsamer um Millisekunden', 'Slow down by milliseconds')} disabled={disabled} /></Row>
        <Check of={[run.soundOnWin, (soundOnWin) => onSettings({ soundOnWin })]} label={t('Ton bei Gewinn', 'Sound on win')} />
        <Check of={[run.soundOnLoss, (soundOnLoss) => onSettings({ soundOnLoss })]} label={t('Ton bei Verlust', 'Sound on loss')} />
      </Group>

      <Group title={t('Gespeicherte Strategien', 'Saved strategies')}>
        <SavedStrategies key={gameSlug} options={o} gameSlug={gameSlug} onLoad={onChange} disabled={disabled} />
      </Group>
    </>
  )
}

interface PartProps { patch: (partial: Partial<Options>) => void; disabled: boolean; t: Translate }

/** Ziel bei Dice und Limbo: fest, zufällig oder als Kombi. */
function Target({ gameSlug, options: o, patch, disabled, t }: PartProps & { gameSlug: string; options: Options }) {
  const isDice = gameSlug === 'dice'
  const clamp = isDice ? (value: number) => clampMultiplier(value) : clampLimboMultiplier
  const target = clamp(o.targetMultiplier ?? 2)
  const over = o.rollOver !== false
  const setTarget = (value: number, rollOver = over) => {
    const next = clamp(value)
    patch(isDice ? { targetMultiplier: next, rollUnder: multiplierToRollUnder(next), rollOver, betHigh: rollOver } : { targetMultiplier: next })
  }
  const mode = o.targetSelectionMode === 'combo' ? 'combo' : o.targetSelectionMode === 'random' || o.isRandomMultiplier ? 'random' : 'static'
  const from = (o.isRandomMultiplier ? o.randomMultiplier1 : o.targetMultiplierFrom) || 2
  const to = (o.isRandomMultiplier ? o.randomMultiplier2 : o.targetMultiplierTo) || 10
  // Limbo spielt zufällig, sobald Von und Bis gesetzt sind, deshalb gehören sie nur zum Zufallsziel.
  const setRange = (low: number, high: number) => patch({ targetSelectionMode: 'random', isRandomMultiplier: false, targetMultiplierFrom: clamp(low), targetMultiplierTo: clamp(high) })

  return (
    <>
      <div className="kit-segment" role="group" aria-label={t('Ziel', 'Target')}>
        <button type="button" disabled={disabled} aria-pressed={mode === 'static'} onClick={() => patch({ targetSelectionMode: 'static', isRandomMultiplier: false, targetMultiplierFrom: 0, targetMultiplierTo: 0 })}>{t('Fest', 'Fixed')}</button>
        <button type="button" disabled={disabled} aria-pressed={mode === 'random'} onClick={() => setRange(from, to)}>{t('Zufällig', 'Random')}</button>
        <button type="button" disabled={disabled} aria-pressed={mode === 'combo'} onClick={() => patch({ targetSelectionMode: 'combo', isRandomMultiplier: false, targetMultiplierFrom: 0, targetMultiplierTo: 0 })}>{t('Kombi', 'Combo')}</button>
      </div>
      {mode === 'static' && (
        <Row label={t('Multiplikator', 'Multiplier')} unit="×"><Num of={[target, setTarget]} min={1.01} decimals label={t('Ziel-Multiplikator', 'Target multiplier')} disabled={disabled} /></Row>
      )}
      {mode === 'static' && (
        <Row label={t('Gewinnchance', 'Win chance')} unit="%">
          {isDice
            ? <Num of={[Math.round(diceWinChance(target) * 100) / 100, (value) => setTarget(multiplierFromWinChance(value))]} min={0.01} max={98} decimals label={t('Gewinnchance', 'Win chance')} disabled={disabled} />
            : <span>{formatFine(99 / target)}</span>}
        </Row>
      )}
      {mode === 'random' && (
        <Row label={t('Zwischen', 'Between')} unit="×">
          <Num of={[from, (value) => setRange(value, to)]} min={1.01} decimals label={t('Von', 'From')} disabled={disabled} />
          <Num of={[to, (value) => setRange(from, value)]} min={1.01} decimals label={t('Bis', 'To')} disabled={disabled} />
        </Row>
      )}
      {isDice && mode !== 'combo' && (
        <Row label={t('Gewinnt mit', 'Wins with')}>
          <select aria-label={t('Richtung', 'Direction')} value={over ? 'over' : 'under'} disabled={disabled} onChange={(event) => setTarget(target, event.target.value === 'over')}>
            <option value="over">{t('hohen Zahlen', 'high numbers')}</option>
            <option value="under">{t('niedrigen Zahlen', 'low numbers')}</option>
          </select>
        </Row>
      )}
      {mode === 'combo' && <Combo options={o} patch={patch} disabled={disabled} t={t} />}
    </>
  )
}

const FIRST_PART: ComboPart = { target: 10, betSize: 0.01 }

function Combo({ options: o, patch, disabled, t }: PartProps & { options: Options }) {
  const parts = o.comboParts?.length ? o.comboParts : [FIRST_PART]
  const setParts = (next: ComboPart[]) => patch({ comboParts: next })
  const setPart = (index: number, change: Partial<ComboPart>) => setParts(parts.map((part, i) => (i === index ? { ...part, ...change } : part)))
  return (
    <>
      <p>{t(`Alle Ziele müssen nacheinander treffen, zusammen ${formatTimes(computeComboMultiplier(parts))}.`, `All targets must hit one after another, ${formatTimes(computeComboMultiplier(parts))} in total.`)}</p>
      <ol className="kit-steps">
        {parts.map((part, index) => (
          <li key={index}>
            <Num of={[part.target, (target) => setPart(index, { target })]} min={1.01} decimals label={t(`Ziel ${index + 1}`, `Target ${index + 1}`)} disabled={disabled} /><small>×</small>
            <Num of={[part.betSize, (betSize) => setPart(index, { betSize })]} decimals placeholder={index ? t('Gewinn', 'win') : undefined} label={t(`Einsatz ${index + 1}`, `Stake ${index + 1}`)} disabled={disabled} /><small>$</small>
            <button type="button" className="pult-icon-btn" disabled={disabled || parts.length < 2} aria-label={t(`Ziel ${index + 1} entfernen`, `Remove target ${index + 1}`)} onClick={() => setParts(parts.filter((_, i) => i !== index))}>×</button>
          </li>
        ))}
      </ol>
      <div className="kit-bar">
        <button type="button" className="pult-btn" disabled={disabled} onClick={() => setParts([...parts, { target: 10, betSize: 0 }])}>{t('Ziel hinzufügen', 'Add target')}</button>
        <button type="button" className="pult-btn" disabled={disabled || parts.length < 2} title={t('Jeder Einsatz wird der Gewinn des Ziels davor.', 'Every stake becomes the win of the target before.')} onClick={() => setParts(recalculateComboBetSizes(parts))}>{t('Gewinn weitersetzen', 'Play on with the win')}</button>
      </div>
      <Check of={[Boolean(o.huntEnabled), (huntEnabled) => patch({ huntEnabled })]} label={t('Zuerst jagen bis', 'First hunt for')} disabled={disabled}>
        {o.huntEnabled && <><Num of={[o.huntMultiplier ?? 30, (huntMultiplier) => patch({ huntMultiplier })]} min={1.01} decimals label={t('Jagd-Multiplikator', 'Hunt multiplier')} disabled={disabled} /><small>×</small></>}
      </Check>
      <Check of={[Boolean(o.isStopOnComboHit), (isStopOnComboHit) => patch({ isStopOnComboHit })]} label={t('Nach der Kombi stoppen', 'Stop after the combo')} disabled={disabled} />
      <button
        type="button"
        className="pult-btn"
        disabled={disabled}
        onClick={() => {
          const { huntEnabled, huntMultiplier, isStopOnComboHit, comboParts } = createHuntMoonshotPreset()
          patch({ targetSelectionMode: 'combo', huntEnabled, huntMultiplier, isStopOnComboHit, comboParts: comboParts?.map((part, i) => (i ? part : { ...part, betSize: o.initialBetSize ?? part.betSize })) })
        }}
      >
        {t('Vorlage: 30× jagen, dann 100×, 1000×, 9900×', 'Preset: hunt 30×, then 100×, 1000×, 9900×')}
      </button>
    </>
  )
}

function Reaction({ label, of: [value, set], percent, withChain, disabled, t }: { label: string; of: Setting<string>; percent: Setting<number>; withChain?: boolean; disabled: boolean; t: Translate }) {
  const grows = value === 'increase' || value === 'decrease'
  return (
    <>
      <label className="pult-set-field">
        <span>{label}</span>
        {/* „martingale“ nach einem Gewinn war schon immer dasselbe wie zurück zum Grundeinsatz */}
        <select value={withChain && value === 'martingale' ? 'reset' : value} disabled={disabled} onChange={(event) => set(event.target.value)}>
          <option value="reset">{t('Zurück zum Grundeinsatz', 'Back to the base stake')}</option>
          <option value="none">{t('Einsatz behalten', 'Keep the stake')}</option>
          <option value="increase">{t('Einsatz erhöhen', 'Raise the stake')}</option>
          <option value="decrease">{t('Einsatz senken', 'Lower the stake')}</option>
          {withChain
            ? <option value="b2b">{t('Gewinn weiterspielen (B2B)', 'Play on with the win (B2B)')}</option>
            : <option value="martingale">{t('Einsatz verdoppeln (Martingale)', 'Double the stake (Martingale)')}</option>}
        </select>
      </label>
      {grows && <Row label={value === 'increase' ? t('Erhöhen um', 'Raise by') : t('Senken um', 'Lower by')} unit="%"><Num of={percent} decimals label={label} disabled={disabled} /></Row>}
    </>
  )
}

function IdRule({ label, on, text: [value, set], example, disabled }: { label: string; on: Setting<boolean>; text: Setting<string>; example: string; disabled: boolean }) {
  return (
    <Check of={on} label={label} disabled={disabled}>
      {on[0] && <input type="text" className="pult-seed" aria-label={label} placeholder={example} value={value} disabled={disabled} onChange={(event) => set(event.target.value)} />}
    </Check>
  )
}

/** [Kennung, Deutsch, Englisch, Einheit]; ohne Einheit braucht die Zeile keinen Wert. */
const IF_TYPES: Array<[ConditionIfType, string, string, string?]> = [
  ['lastWin', 'letzter Einsatz gewonnen', 'last bet won'],
  ['lastLoss', 'letzter Einsatz verloren', 'last bet lost'],
  ['winStreakAtLeast', 'Gewinne in Folge ab', 'wins in a row from', ''],
  ['lossStreakAtLeast', 'Verluste in Folge ab', 'losses in a row from', ''],
  ['everyNBets', 'alle so viele Einsätze', 'every so many bets', ''],
  ['multiAbove', 'Multiplikator ab', 'multiplier from', '×'],
  ['multiBelow', 'Multiplikator unter', 'multiplier below', '×'],
  ['rollUnder', 'Zahl unter', 'number below', ''],
  ['rollOver', 'Zahl über', 'number above', ''],
  ['profitAbove', 'Gewinn ab', 'profit from', '$'],
  ['profitBelow', 'Verlust ab', 'loss from', '$'],
  ['drawdownAbove', 'unter dem Höchststand um', 'below the peak by', '$'],
  ['wagerAbove', 'Umsatz ab', 'wagered from', '$'],
]
const THEN_TYPES: Array<[ConditionThenType, string, string, string?]> = [
  ['stop', 'stoppen', 'stop'],
  ['flipDirection', 'über und unter tauschen', 'swap over and under'],
  ['setAmount', 'Einsatz setzen auf', 'set stake to', '$'],
  ['addAmount', 'Einsatz erhöhen um', 'raise stake by', '$'],
  ['multiplyAmount', 'Einsatz mal', 'multiply stake by', '×'],
  ['setTargetMulti', 'Ziel setzen auf', 'set target to', '×'],
  ['setWinChance', 'Gewinnchance setzen auf', 'set win chance to', '%'],
  ['setRollUnder', 'gewinnt unter', 'wins below', ''],
  ['setRollOver', 'gewinnt über', 'wins above', ''],
  ['resetSeed', 'Seed wechseln', 'change seed'],
  ['depositToVault', 'in den Tresor', 'move to the vault', '$'],
  ['resetStats', 'Statistik leeren', 'clear statistics'],
]

function ConditionRules({ blocks, onChange, disabled, t }: { blocks: ConditionBlock[]; onChange: (next: ConditionBlock[]) => void; disabled: boolean; t: Translate }) {
  const change = (id: string, next: Partial<ConditionBlock>) => onChange(blocks.map((block) => (block.id === id ? { ...block, ...next } : block)))
  return (
    <>
      <p>{t('Vor jedem Einsatz gilt die erste Regel, die zutrifft. „Verlust ab“ und ähnliche treffen so lange zu, bis sich der Stand ändert.', 'Before every bet the first matching rule applies. “Loss from” and similar ones keep matching until the result changes.')}</p>
      <ol className="kit-rules">
        {blocks.map((block, index) => {
          const when = IF_TYPES.find(([id]) => id === block.ifType)
          // „switchOverUnder“ aus alten Profilen tut dasselbe wie „flipDirection“
          const thenType = block.thenType === 'switchOverUnder' ? 'flipDirection' : block.thenType
          const then = THEN_TYPES.find(([id]) => id === thenType)
          return (
            <li key={block.id}>
              <div>
                <span>{t('Wenn', 'If')}</span>
                <select aria-label={t(`Bedingung ${index + 1}`, `Condition ${index + 1}`)} value={block.ifType} disabled={disabled} onChange={(event) => change(block.id, { ifType: event.target.value as ConditionIfType })}>
                  {IF_TYPES.map(([id, de, en]) => <option key={id} value={id}>{t(de, en)}</option>)}
                </select>
                {when?.[3] !== undefined && <><Num of={[block.ifValue ?? 0, (ifValue) => change(block.id, { ifValue })]} decimals label={t('Wert', 'Value')} disabled={disabled} /><small>{when[3]}</small></>}
              </div>
              <div>
                <span>{t('dann', 'then')}</span>
                <select aria-label={t(`Folge ${index + 1}`, `Action ${index + 1}`)} value={thenType} disabled={disabled} onChange={(event) => change(block.id, { thenType: event.target.value as ConditionThenType })}>
                  {!then && <option value={thenType}>{t('ohne Wirkung', 'no effect')}</option>}
                  {THEN_TYPES.map(([id, de, en]) => <option key={id} value={id}>{t(de, en)}</option>)}
                </select>
                {then?.[3] !== undefined && <><Num of={[block.thenValue ?? 0, (thenValue) => change(block.id, { thenValue })]} decimals label={t('Wert', 'Value')} disabled={disabled} /><small>{then[3]}</small></>}
              </div>
              <button type="button" className="pult-icon-btn" disabled={disabled} aria-label={t(`Regel ${index + 1} löschen`, `Delete rule ${index + 1}`)} onClick={() => onChange(blocks.filter(({ id }) => id !== block.id))}>×</button>
            </li>
          )
        })}
      </ol>
      <button type="button" className="pult-btn" disabled={disabled} onClick={() => onChange([...blocks, { id: crypto.randomUUID(), ifType: 'lossStreakAtLeast', ifValue: 10, thenType: 'stop' }])}>{t('Regel hinzufügen', 'Add rule')}</button>
    </>
  )
}
