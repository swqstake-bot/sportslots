/**
 * Script Builder – Mechaniken per Klick auswählen, als Profil (.json) exportieren.
 * Übersichtlich in aufklappbaren Sektionen gruppiert.
 */

import { useState, useCallback } from 'react'
import {
  DEFAULT_PROFILE_OPTIONS,
  type OriginalsProfile,
  type ProfileOptions,
  type OriginalsGame,
} from './profileSchema'
import { getT, useT } from '../../../../../i18n/useT'


const COMMON_OPTION_KEYS: (keyof ProfileOptions)[] = [
  'game', 'initialBetSize', 'betSize', 'onWin', 'increaseOnWin', 'onLoss', 'increaseOnLoss',
  'stopOnProfit', 'stopOnLoss', 'stopOnTotalWagered',
  'isStopOnWinStreak', 'stopOnWinStreak', 'isStopOnLossStreak', 'stopOnLossStreak', 'isStopOnB2bStreak', 'stopOnB2bStreak',
  'b2bTakeProfitAfterWins', 'b2bTakeProfitAtChainMultiplier', 'b2bTakeProfitChainProfitPct', 'b2bTakeProfitChainProfitUsd',
  'b2bRotateSeedOnTakeProfit', 'b2bEscalateBaseEveryTakeProfits', 'b2bEscalateBasePct', 'b2bMaxBaseBetUsd',
  'b2bSmartTakeProfitAtMulti',
  'b2bSmartTakeProfitAtChainProfitUsd',
  'b2bSmartTakeProfitAtChainProfitPctOfBase',
  'b2bSmartTakeProfitPeelPct',
  'isSeedChangeAfterRolls', 'seedChangeAfterRolls', 'increaseBetAfterSeedReset', 'seedResetOnLossStreak', 'resetSeedOnLoss', 'seedResetOnLossAmount', 'isVaultAllProfits', 'vaultProfitsThreshold',
]
const GAME_OPTION_KEYS: Record<OriginalsGame, (keyof ProfileOptions)[]> = {
  keno: [
    'risk', 'numbers', 'randomNumbersFrom', 'randomNumbersTo',
    'useHeatmapHotNumbers', 'heatmapHotNumbers', 'heatmapRange',
    'kenoHeatmapCycleEnabled', 'kenoHeatmapPrerollBets', 'kenoHeatmapAttackBets',
    'kenoHeatmapPrerollBetSize', 'kenoHeatmapAttackBetSize', 'kenoHeatmapPickCount',
  ],
  mines: ['mines', 'diamonds', 'randomMinesFrom', 'randomMinesTo', 'randomDiamondsFrom', 'randomDiamondsTo'],
  dice: ['rollUnder', 'rollOver'],
  limbo: ['targetMultiplier'],
  plinko: ['rows', 'plinkoRisk'],
}

function optionsForExport(opts: ProfileOptions): Partial<ProfileOptions> {
  const game = opts.game as OriginalsGame
  const keys = [...COMMON_OPTION_KEYS, ...(GAME_OPTION_KEYS[game] || [])]
  const out: Partial<ProfileOptions> = {}
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(opts, k)) {
      ;(out as Record<string, unknown>)[k] = opts[k]
    }
  }
  return out
}

const GAMES: { id: OriginalsGame; label: string }[] = [
  { id: 'dice', label: 'Dice' },
  { id: 'limbo', label: 'Limbo' },
  { id: 'mines', label: 'Mines' },
  { id: 'plinko', label: 'Plinko' },
  { id: 'keno', label: 'Keno' },
]

export default function OriginalsScriptBuilder({ onUse }: { onUse: (json: string) => void }) {
  const t = useT()
  const [name, setName] = useState(() => getT()('Mein Profil', 'My profile'))
  const [opts, setOpts] = useState<ProfileOptions>({ ...DEFAULT_PROFILE_OPTIONS })

  const updateOpt = useCallback(<K extends keyof ProfileOptions>(key: K, value: ProfileOptions[K]) => {
    setOpts((p) => ({ ...p, [key]: value }))
  }, [])

  const profileJson = () => {
    const profile: OriginalsProfile = { name, options: optionsForExport(opts), lastUsed: false, favorite: false, loadOnStart: false }
    return JSON.stringify(profile, null, 2)
  }

  const exportProfile = () => {
    const url = URL.createObjectURL(new Blob([profileJson()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `profile-${name.replace(/\s+/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="kit-main">

      <details className="kit-panel kit-fold" open>
        <summary>{t('Grundlagen', 'Basics')}</summary>
        <div className="kit-form">
          <div>
            <label>{t('Name', 'Profile name')}</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Mein Profil', 'My profile')} />
          </div>
          <div>
            <label>{t('Spiel', 'Game')}</label>
            <select value={opts.game} onChange={(e) => updateOpt('game', e.target.value as OriginalsGame)}>
              {GAMES.map((g) => (
                <option key={g.id} value={g.id}>{g.label}</option>
              ))}
            </select>
          </div>
        </div>
      </details>

      <details className="kit-panel kit-fold" open>
        <summary>{t('Einsatz und Verhalten', 'Stake and behaviour')}</summary>
        <div className="kit-form">
          <div>
            <label>{t('Einsatz ($)', 'Stake ($)')}</label>
            <input type="number" min="0" step="any" value={opts.initialBetSize} onChange={(e) => { const v = Number(e.target.value); updateOpt('initialBetSize', v); updateOpt('betSize', v) }} placeholder="0.01" title={t('Betrag in Dollar', 'Amount in dollars')} />
          </div>
          <div>
            <label>{t('Bei Gewinn', 'On win')}</label>
            <select value={opts.onWin} onChange={(e) => updateOpt('onWin', e.target.value as ProfileOptions['onWin'])} title={t('B2B spielt den Gewinn weiter.', 'B2B plays on with the win.')}>
              <option value="reset">{t('Zurück zum Grundeinsatz', 'Back to base')}</option>
              <option value="b2b">{t('Gewinn weiterspielen (B2B)', 'Play on with the win (B2B)')}</option>
              <option value="martingale">Martingale</option>
              <option value="increase">+ %</option>
              <option value="none">{t('Nichts ändern', 'No change')}</option>
            </select>
          </div>
          <div>
            <label>{t('Bei Verlust', 'On loss')}</label>
            <select value={opts.onLoss} onChange={(e) => updateOpt('onLoss', e.target.value as ProfileOptions['onLoss'])}>
              <option value="reset">{t('Zurück zum Grundeinsatz', 'Back to base')}</option>
              <option value="martingale">Martingale</option>
              <option value="increase">+ %</option>
              <option value="none">{t('Nichts ändern', 'No change')}</option>
            </select>
          </div>
          <div>
            <label title={t('Nur wenn bei Gewinn erhöht wird', 'Only if the stake rises on a win')}>{t('Erhöhen bei Gewinn (%)', 'Raise on win (%)')}</label>
            <input type="number" min="0" value={opts.increaseOnWin} onChange={(e) => updateOpt('increaseOnWin', Number(e.target.value))} />
          </div>
          <div>
            <label title={t('Nur wenn bei Verlust erhöht wird', 'Only if the stake rises on a loss')}>{t('Erhöhen bei Verlust (%)', 'Raise on loss (%)')}</label>
            <input type="number" min="0" value={opts.increaseOnLoss} onChange={(e) => updateOpt('increaseOnLoss', Number(e.target.value))} />
          </div>
        </div>
      </details>

      <details className="kit-panel kit-fold">
        <summary>{t('Stopp-Regeln', 'Stop rules')}</summary>
        <div className="kit-form">
          <div>
            <label>{t('Gewinn ab ($)', 'Profit from ($)')}</label>
            <input type="number" min="0" step="any" value={opts.stopOnProfit} onChange={(e) => updateOpt('stopOnProfit', Number(e.target.value))} />
          </div>
          <div>
            <label>{t('Verlust ab ($)', 'Loss from ($)')}</label>
            <input type="number" min="0" step="any" value={opts.stopOnLoss} onChange={(e) => updateOpt('stopOnLoss', Number(e.target.value))} />
          </div>
          <div>
            <label title={t('Stoppt, sobald dieser Umsatz erreicht ist. 0 = aus.', 'Stops once this amount is wagered. 0 = off.')}>{t('Umsatz ab ($)', 'Wagered from ($)')}</label>
            <input type="number" min="0" step="any" value={opts.stopOnTotalWagered} onChange={(e) => updateOpt('stopOnTotalWagered', Number(e.target.value))} placeholder={t('0 = aus', '0 = off')} />
          </div>
          <div>
            <label className="kit-tick">
              <input type="checkbox" checked={opts.isStopOnWinStreak} onChange={(e) => updateOpt('isStopOnWinStreak', e.target.checked)} />
              <span>{t('Gewinnserie', 'Win streak')}</span>
            </label>
            <input type="number" min="0" value={opts.stopOnWinStreak} onChange={(e) => updateOpt('stopOnWinStreak', Number(e.target.value))} />
          </div>
          <div>
            <label className="kit-tick">
              <input type="checkbox" checked={opts.isStopOnLossStreak} onChange={(e) => updateOpt('isStopOnLossStreak', e.target.checked)} />
              <span>{t('Verlustserie', 'Loss streak')}</span>
            </label>
            <input type="number" min="0" value={opts.stopOnLossStreak} onChange={(e) => updateOpt('stopOnLossStreak', Number(e.target.value))} />
          </div>
          <div>
            <label className="kit-tick">
              <input type="checkbox" checked={opts.isStopOnB2bStreak} onChange={(e) => updateOpt('isStopOnB2bStreak', e.target.checked)} />
              <span title={t('Stoppt nach so vielen Gewinnen in Folge, sinnvoll mit B2B.', 'Stops after this many wins in a row, useful with B2B.')}>{t('Kettenlänge', 'Chain length')}</span>
            </label>
            <input type="number" min="0" value={opts.stopOnB2bStreak} onChange={(e) => updateOpt('stopOnB2bStreak', Number(e.target.value))} />
          </div>
        </div>
      </details>

      {opts.onWin === 'b2b' && (
        <details className="kit-panel kit-fold" open>
        <summary>{t('Gewinnkette auszahlen', 'Cash out the win chain')}</summary>
          <p className="kit-note">
            {t('Teilweise auszahlen: Trifft eine der Regeln zu, wird ein Teil gesichert und der Rest spielt in der Kette weiter.', 'Partial cash-out: once one rule matches, a part is secured and the rest keeps playing in the chain.')}
          </p>
          <div className="kit-form">
            <div>
              <label title={t('2 oder 200 = Einsatz ab 200 % des Grundeinsatzes', '2 or 200 = stake from 200% of base')}>{t('Ab × Grundeinsatz', 'From × base')}</label>
              <input type="number" min="0" step="0.1" value={opts.b2bSmartTakeProfitAtMulti} onChange={(e) => updateOpt('b2bSmartTakeProfitAtMulti', Number(e.target.value))} placeholder="2" />
            </div>
            <div>
              <label title={t('Gewinn seit Beginn der Kette', 'Profit since the chain started')}>{t('Ab Kettengewinn ($)', 'From chain profit ($)')}</label>
              <input type="number" min="0" step="0.01" value={opts.b2bSmartTakeProfitAtChainProfitUsd} onChange={(e) => updateOpt('b2bSmartTakeProfitAtChainProfitUsd', Number(e.target.value))} placeholder="12" />
            </div>
            <div>
              <label title={t('200 = Kettengewinn ab 200 % des Grundeinsatzes', '200 = chain profit from 200% of base')}>{t('Ab Kettengewinn (% vom Grundeinsatz)', 'From chain profit (% of base)')}</label>
              <input type="number" min="0" step="1" value={opts.b2bSmartTakeProfitAtChainProfitPctOfBase} onChange={(e) => updateOpt('b2bSmartTakeProfitAtChainProfitPctOfBase', Number(e.target.value))} placeholder="200" />
            </div>
            <div>
              <label title={t('Dieser Teil wird nicht weitergespielt', 'This part is not played on')}>{t('Davon sichern (%)', 'Secure (%)')}</label>
              <input type="number" min="0" max="100" step="1" value={opts.b2bSmartTakeProfitPeelPct} onChange={(e) => updateOpt('b2bSmartTakeProfitPeelPct', Number(e.target.value))} placeholder="40" />
            </div>
          </div>
          <p className="kit-note">{t('Ganz auszahlen und zurück zum Grundeinsatz:', 'Cash out fully and return to base:')}</p>
          <div className="kit-form">
            <div>
              <label title={t('0 = aus, 5 = nach dem fünften Gewinn', '0 = off, 5 = after the fifth win')}>{t('Nach Gewinnen (0 = aus)', 'After wins (0 = off)')}</label>
              <input type="number" min="0" value={opts.b2bTakeProfitAfterWins} onChange={(e) => updateOpt('b2bTakeProfitAfterWins', Number(e.target.value))} placeholder="5" />
            </div>
            <div>
              <label title={t('Wenn der nächste Einsatz dieses Vielfache des ersten erreicht', 'When the next stake reaches this multiple of the first')}>{t('Ab Ketten-Multiplikator (0 = aus)', 'From chain multiplier (0 = off)')}</label>
              <input type="number" min="0" step="0.1" value={opts.b2bTakeProfitAtChainMultiplier} onChange={(e) => updateOpt('b2bTakeProfitAtChainMultiplier', Number(e.target.value))} placeholder="6" />
            </div>
            <div>
              <label title={t('Kettengewinn in Prozent vom ersten Einsatz', 'Chain profit in percent of the first stake')}>{t('Ab Kettengewinn in % (0 = aus)', 'From chain profit in % (0 = off)')}</label>
              <input type="number" min="0" step="1" value={opts.b2bTakeProfitChainProfitPct} onChange={(e) => updateOpt('b2bTakeProfitChainProfitPct', Number(e.target.value))} placeholder="40" />
            </div>
            <div>
              <label title={t('Gewinn seit Beginn der Kette', 'Profit since the chain started')}>{t('Ab Kettengewinn in $ (0 = aus)', 'From chain profit in $ (0 = off)')}</label>
              <input type="number" min="0" step="0.01" value={opts.b2bTakeProfitChainProfitUsd} onChange={(e) => updateOpt('b2bTakeProfitChainProfitUsd', Number(e.target.value))} placeholder="1.5" />
            </div>
            <div className="flex items-end">
              <label className="kit-tick">
                <input type="checkbox" checked={opts.b2bRotateSeedOnTakeProfit} onChange={(e) => updateOpt('b2bRotateSeedOnTakeProfit', e.target.checked)} />
                <span>{t('Seed bei Auszahlung wechseln', 'Change seed on cash-out')}</span>
              </label>
            </div>
            <div>
              <label title={t('Nach so vielen Auszahlungen steigt der Grundeinsatz. 0 = aus.', 'The base stake rises after this many cash-outs. 0 = off.')}>{t('Grundeinsatz erhöhen nach Auszahlungen', 'Raise base after cash-outs')}</label>
              <input type="number" min="0" value={opts.b2bEscalateBaseEveryTakeProfits} onChange={(e) => updateOpt('b2bEscalateBaseEveryTakeProfits', Number(e.target.value))} placeholder="4" />
            </div>
            <div>
              <label>{t('Grundeinsatz erhöhen um %', 'Raise base by %')}</label>
              <input type="number" min="0" step="1" value={opts.b2bEscalateBasePct} onChange={(e) => updateOpt('b2bEscalateBasePct', Number(e.target.value))} placeholder="10" />
            </div>
            <div>
              <label title={t('0 = ohne Grenze', '0 = no limit')}>{t('Höchster Grundeinsatz ($, 0 = aus)', 'Highest base stake ($, 0 = off)')}</label>
              <input type="number" min="0" step="0.01" value={opts.b2bMaxBaseBetUsd} onChange={(e) => updateOpt('b2bMaxBaseBetUsd', Number(e.target.value))} placeholder="0.2" />
            </div>
          </div>
        </details>
      )}

      <details className="kit-panel kit-fold">
        <summary>{t('Seed und Einsatzleiter', 'Seed and stake ladder')}</summary>
        <div className="kit-form">
          <div>
            <label className="kit-tick">
              <input type="checkbox" checked={opts.isSeedChangeAfterRolls} onChange={(e) => updateOpt('isSeedChangeAfterRolls', e.target.checked)} />
              <span>{t('Seed wechseln nach Spins', 'Change seed after spins')}</span>
            </label>
            <input type="number" min="0" value={opts.seedChangeAfterRolls} onChange={(e) => updateOpt('seedChangeAfterRolls', Number(e.target.value))} placeholder="e.g. 25" />
          </div>
          <div>
            <label title={t('Nach jedem Block steigt der Einsatz um diesen Betrag', 'The stake rises by this amount after each block')}>{t('Einsatz + je Block ($)', 'Stake + per block ($)')}</label>
            <input type="number" min="0" step="0.01" value={opts.increaseBetAfterSeedReset} onChange={(e) => updateOpt('increaseBetAfterSeedReset', Number(e.target.value))} placeholder="0.01" />
          </div>
          <div>
            <label title={t('Seed nach so vielen Verlusten in Folge wechseln (0 = aus)', 'Change seed after this many losses in a row (0 = off)')}>{t('Seed bei Verlustserie (0 = aus)', 'Seed on loss streak (0 = off)')}</label>
            <input type="number" min="0" value={opts.seedResetOnLossStreak} onChange={(e) => updateOpt('seedResetOnLossStreak', Number(e.target.value))} placeholder="0" />
          </div>
          <div>
            <label title={t('Seed wechseln, sobald der Lauf so viel verloren hat', 'Change seed once the run has lost this much')}>{t('Seed ab Verlust ($, 0 = aus)', 'Seed from loss ($, 0 = off)')}</label>
            <input type="number" min="0" step="0.01" value={opts.seedResetOnLossAmount ?? 0} onChange={(e) => updateOpt('seedResetOnLossAmount', Number(e.target.value))} placeholder="0" />
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 mt-3" title={t('Bei jedem Verlust neuer Seed, der Block beginnt von vorn', 'New seed on every loss, the block restarts')}>
              <input type="checkbox" checked={opts.resetSeedOnLoss ?? false} onChange={(e) => updateOpt('resetSeedOnLoss', e.target.checked)} />
              <span>{t('Seed bei jedem Verlust wechseln', 'Change seed on every loss')}</span>
            </label>
          </div>
        </div>
        {opts.isSeedChangeAfterRolls && opts.seedChangeAfterRolls > 0 && (
          <p className="kit-note">
            {t('Alle ', 'Every ')}{opts.seedChangeAfterRolls}{t(' Einsätze beginnt ein neuer Block. Einsatz = Grundeinsatz + (Nummer des Blocks × ', ' bets start a new block. Stake = base + (block number × ')}{opts.increaseBetAfterSeedReset || '0.01'}).
          </p>
        )}
      </details>

      {opts.game === 'keno' && (
        <details className="kit-panel kit-fold" open>
        <summary>Keno</summary>
          <div className="kit-form">
            <div>
              <label>{t('Risiko', 'Risk')}</label>
              <select value={opts.risk} onChange={(e) => updateOpt('risk', e.target.value as ProfileOptions['risk'])}>
                <option value="low">{t('Niedrig', 'Low')}</option>
                <option value="medium">{t('Mittel', 'Medium')}</option>
                <option value="high">{t('Hoch', 'High')}</option>
                <option value="classic">{t('Klassisch', 'Classic')}</option>
              </select>
            </div>
            <div>
              <label title={t('Zufällige Anzahl zwischen beiden Werten', 'Random count between both values')}>{t('Zufällige Felder von', 'Random picks from')}</label>
              <input type="number" min="0" max="10" value={opts.randomNumbersFrom} onChange={(e) => updateOpt('randomNumbersFrom', Number(e.target.value))} placeholder={t('0 = feste Zahlen', '0 = fixed numbers')} />
            </div>
            <div>
              <label>{t('Zufällige Felder bis', 'Random picks to')}</label>
              <input type="number" min="0" max="10" value={opts.randomNumbersTo} onChange={(e) => updateOpt('randomNumbersTo', Number(e.target.value))} />
            </div>
            <div>
              <label className="kit-tick">
                <input type="checkbox" checked={opts.useHeatmapHotNumbers} onChange={(e) => updateOpt('useHeatmapHotNumbers', e.target.checked)} />
                <span>{t('Häufige Zahlen', 'Frequent numbers')}</span>
              </label>
            </div>
            <div>
              <label>{t('Wie viele häufige Zahlen', 'How many frequent numbers')}</label>
              <input type="number" min="0" max="10" value={opts.heatmapHotNumbers} onChange={(e) => updateOpt('heatmapHotNumbers', Number(e.target.value))} disabled={!opts.useHeatmapHotNumbers} />
            </div>
            <div>
              <label>{t('Aus den häufigsten (1 bis X)', 'From the most frequent (1 to X)')}</label>
              <input type="number" min="1" max="39" value={opts.heatmapRange} onChange={(e) => updateOpt('heatmapRange', Number(e.target.value))} disabled={!opts.useHeatmapHotNumbers && !opts.kenoHeatmapCycleEnabled} />
            </div>
          </div>
          <div className="kit-form">
            <p className="kit-note">
              {t('Erst werden mit kleinem Einsatz Zahlen gezählt, dann spielt der Bot die häufigsten.', 'First the bot counts numbers at a small stake, then it plays the most frequent ones.')}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="flex items-end sm:col-span-2">
                <label className="kit-tick">
                  <input type="checkbox" checked={opts.kenoHeatmapCycleEnabled} onChange={(e) => updateOpt('kenoHeatmapCycleEnabled', e.target.checked)} />
                  <span>{t('Zählen und spielen abwechseln', 'Alternate counting and playing')}</span>
                </label>
              </div>
              <div>
                <label>{t('Einsätze zum Zählen', 'Bets for counting')}</label>
                <input type="number" min="1" value={opts.kenoHeatmapPrerollBets} onChange={(e) => updateOpt('kenoHeatmapPrerollBets', Number(e.target.value))} disabled={!opts.kenoHeatmapCycleEnabled} />
              </div>
              <div>
                <label>{t('Einsätze zum Spielen', 'Bets for playing')}</label>
                <input type="number" min="1" value={opts.kenoHeatmapAttackBets} onChange={(e) => updateOpt('kenoHeatmapAttackBets', Number(e.target.value))} disabled={!opts.kenoHeatmapCycleEnabled} />
              </div>
              <div>
                <label>{t('Einsatz beim Zählen ($)', 'Stake while counting ($)')}</label>
                <input type="number" min="0.0001" step="0.01" value={opts.kenoHeatmapPrerollBetSize} onChange={(e) => updateOpt('kenoHeatmapPrerollBetSize', Number(e.target.value))} disabled={!opts.kenoHeatmapCycleEnabled} />
              </div>
              <div>
                <label>{t('Einsatz beim Spielen ($)', 'Stake while playing ($)')}</label>
                <input type="number" min="0.0001" step="0.01" value={opts.kenoHeatmapAttackBetSize} onChange={(e) => updateOpt('kenoHeatmapAttackBetSize', Number(e.target.value))} disabled={!opts.kenoHeatmapCycleEnabled} />
              </div>
              <div>
                <label>{t('Zahlen je Einsatz', 'Numbers per bet')}</label>
                <input type="number" min="1" max="10" value={opts.kenoHeatmapPickCount} onChange={(e) => updateOpt('kenoHeatmapPickCount', Number(e.target.value))} disabled={!opts.kenoHeatmapCycleEnabled} />
              </div>
            </div>
          </div>
        </details>
      )}

      {opts.game === 'mines' && (
        <details className="kit-panel kit-fold" open>
        <summary>Mines</summary>
          <div className="kit-form">
            <div>
              <label>Mines</label>
              <input type="number" min={1} max={24} value={opts.mines} onChange={(e) => updateOpt('mines', Number(e.target.value))} />
            </div>
            <div>
              <label>{t('Diamanten', 'Diamonds')}</label>
              <input type="number" min="1" max="24" value={opts.diamonds} onChange={(e) => updateOpt('diamonds', Number(e.target.value))} />
            </div>
            <div>
              <label>{t('Zufällige Minen von', 'Random mines from')}</label>
              <input type="number" min="0" value={opts.randomMinesFrom} onChange={(e) => updateOpt('randomMinesFrom', Number(e.target.value))} />
            </div>
            <div>
              <label>{t('Zufällige Minen bis', 'Random mines to')}</label>
              <input type="number" min="0" value={opts.randomMinesTo} onChange={(e) => updateOpt('randomMinesTo', Number(e.target.value))} />
            </div>
          </div>
        </details>
      )}

      {opts.game === 'dice' && (
        <details className="kit-panel kit-fold" open>
        <summary>Dice</summary>
          <div className="kit-form">
            <div>
              <label>{t('Unter (Chance %)', 'Under (chance %)')}</label>
              <input type="number" min="0.01" max="99.99" step="0.01" value={opts.rollUnder} onChange={(e) => updateOpt('rollUnder', Number(e.target.value))} />
            </div>
            <div className="flex items-end">
              <label className="kit-tick">
                <input type="checkbox" checked={opts.rollOver} onChange={(e) => updateOpt('rollOver', e.target.checked)} />
                <span>{t('Über', 'Over')}</span>
              </label>
            </div>
          </div>
        </details>
      )}

      {opts.game === 'limbo' && (
        <details className="kit-panel kit-fold" open>
        <summary>Limbo</summary>
          <div className="kit-form">
            <div>
              <label>{t('Ziel-Multiplikator', 'Target multiplier')}</label>
              <input type="number" min="1.01" max="1000000" step="0.01" value={opts.targetMultiplier} onChange={(e) => updateOpt('targetMultiplier', Number(e.target.value))} />
            </div>
          </div>
        </details>
      )}

      {opts.game === 'plinko' && (
        <details className="kit-panel kit-fold" open>
        <summary>Plinko</summary>
          <div className="kit-form">
            <div>
              <label>{t('Reihen', 'Rows')}</label>
              <input type="number" min={8} max={16} value={opts.rows} onChange={(e) => updateOpt('rows', Number(e.target.value))} />
            </div>
            <div>
              <label>{t('Risiko', 'Risk')}</label>
              <select value={opts.plinkoRisk} onChange={(e) => updateOpt('plinkoRisk', e.target.value as ProfileOptions['plinkoRisk'])}>
                <option value="low">{t('Niedrig', 'Low')}</option>
                <option value="medium">{t('Mittel', 'Medium')}</option>
                <option value="high">{t('Hoch', 'High')}</option>
                <option value="expert">{t('Experte', 'Expert')}</option>
              </select>
            </div>
          </div>
        </details>
      )}

      <div className="kit-bar">
        <button type="button" onClick={() => onUse(profileJson())} className="pult-btn is-primary">{t('Übernehmen', 'Use this profile')}</button>
        <button type="button" onClick={exportProfile} className="pult-btn">{t('Als Datei speichern', 'Save as file')}</button>
      </div>
    </div>
  )
}
