import type { ReactNode } from 'react'
import { Check, Num, Row } from '../../../../Pult/kit'
import { formatTimes } from '../../../../Pult/pultFormat'
import { useT, type Translate } from '../../../../../i18n/useT'
import { KENO_PICK_MAX, normalizeKenoPicks } from '../keno/kenoNumbers'
import type { OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import { columnsForDifficulty, normalizeEggLevels } from './dragonTower'
import PacksSettings from './PacksSettings'
import { findPlinkoConfigForTarget, PLINKO_ALL_TARGETS, type PlinkoRiskKey } from './plinkoMultipliers'
import { maxRoundsFor, roundMultiplierFor } from './roundMultiplierTables'
import { barsPayoutMulti, chickenPayoutMulti, dragonTowerPayoutMulti, listMinesPayoutOptions, maxMinesDiamonds, rpsPayoutMulti, tarotPayoutOptions } from './payoutTables/rhPayoutLookup'

type Options = OriginalsWorkbenchOptions

export interface GameSettingsProps {
  slug: string
  options: Options
  patch: (partial: Partial<Options>) => void
  disabled: boolean
  currency: string
}

/** Alles, was ein Spiel außer Dice und Limbo selbst einstellt. */
export default function GameSettings({ slug, options: o, patch, disabled, currency }: GameSettingsProps) {
  const t = useT()

  const pick = (label: string, value: string, options: Array<[string, string]>, set: (value: string) => void) => (
    <Row label={label}>
      <select aria-label={label} value={value} disabled={disabled} onChange={(event) => set(event.target.value)}>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </Row>
  )
  const risks: Array<[string, string]> = [['low', t('Niedrig', 'Low')], ['medium', t('Mittel', 'Medium')], ['high', t('Hoch', 'High')]]
  const difficulties: Array<[string, string]> = [['easy', t('Leicht', 'Easy')], ['medium', t('Mittel', 'Medium')], ['hard', t('Schwer', 'Hard')], ['expert', t('Experte', 'Expert')], ['master', t('Meister', 'Master')]]
  const level = (fallback: string, count = 5, extra?: Partial<Options>) => pick(t('Schwierigkeit', 'Difficulty'), o.difficulty ?? fallback, difficulties.slice(0, count), (value) => patch({ difficulty: value as Options['difficulty'], ...extra }))
  const pays = (multi: number | null | undefined, label = t('Auszahlung', 'Payout')) => multi != null && <Row label={label}><strong>{formatTimes(multi)}</strong></Row>

  switch (slug) {
    case 'mines': {
      const mines = o.mines ?? 3
      const most = maxMinesDiamonds(mines)
      const gems = Math.min(most, Math.max(1, o.diamonds ?? 2))
      const payouts = new Map(listMinesPayoutOptions(mines).map((entry) => [entry.diamonds, entry.multi]))
      // Feste Felder gelten nur, wenn es genau so viele sind wie Diamanten, sonst passt die Auswahl nicht zur Auszahlung.
      const fields = (o.minesFields ?? []).slice(0, gems)
      return (
        <>
          <Row label={t('Minen', 'Mines')}><Num of={[mines, (value) => patch({ mines: value, diamonds: Math.min(maxMinesDiamonds(value), gems) })]} min={1} max={24} label={t('Anzahl Minen', 'Number of mines')} disabled={disabled} /></Row>
          {pick(t('Aufdecken', 'Reveal'), String(gems), Array.from({ length: most }, (_, i) => {
            const multi = payouts.get(i + 1)
            return [String(i + 1), `${i + 1}${multi != null ? `, ${formatTimes(multi)}` : ''}`]
          }), (value) => patch({ diamonds: Number(value), minesFields: fields.slice(0, Number(value)) }))}
          <Tiles
            label={t('Felder für Mines', 'Tiles for Mines')} columns={5} count={25} first={0} max={gems} picked={fields} ordered disabled={disabled} t={t}
            onChange={(minesFields) => patch({ minesFields })}
            empty={t('Ohne Auswahl sind die Felder jedes Mal zufällig.', 'Without a choice the tiles are random each time.')}
          />
        </>
      )
    }
    case 'plinko': {
      const stop = o.isStopOnMultiplier ? Number(o.stopOnMultiplier) || 0 : 0
      return (
        <>
          {pick(t('Reihen', 'Rows'), String(Math.min(16, Math.max(8, o.rows ?? 16))), Array.from({ length: 9 }, (_, i) => [String(i + 8), String(i + 8)]), (value) => patch({ rows: Number(value) }))}
          {pick(t('Risiko', 'Risk'), o.plinkoRisk ?? 'low', [...risks, ['expert', t('Experte', 'Expert')]], (value) => patch({ plinkoRisk: value as PlinkoRiskKey }))}
          {pick(t('Stoppen beim Fach', 'Stop on slot'), String(stop), [['0', t('ohne Stopp', 'no stop')], ...(stop && !PLINKO_ALL_TARGETS.includes(stop) ? [stop] : []).concat(PLINKO_ALL_TARGETS).map((target): [string, string] => [String(target), formatTimes(target)])], (value) => {
            const target = Number(value)
            const board = target ? findPlinkoConfigForTarget(target) : null
            patch({ isStopOnMultiplier: target > 0, stopOnMultiplier: target, plinkoTarget: target, ...(board ? { rows: board.rows, plinkoRisk: board.risk } : null) })
          })}
          <p>{t('Wenn du ein Fach wählst, stellt der Bot Reihen und Risiko passend ein.', 'When you pick a slot, the bot sets rows and risk to match.')}</p>
        </>
      )
    }
    case 'keno': {
      const random = Boolean(o.useHeatmapHotNumbers) || Number(o.randomNumbersFrom) > 0 || Number(o.randomNumbersTo) > 0
      const amount = (o.useHeatmapHotNumbers ? o.heatmapHotNumbers : o.randomNumbersTo || o.randomNumbersFrom) || 8
      const setRandom = (count: number) => patch({ useHeatmapHotNumbers: false, numbers: [], randomNumbersFrom: count, randomNumbersTo: count })
      const setFixed = (numbers: number[]) => patch({ useHeatmapHotNumbers: false, numbers: normalizeKenoPicks(numbers), randomNumbersFrom: 0, randomNumbersTo: 0 })
      return (
        <>
          {pick(t('Risiko', 'Risk'), o.risk === 'classic' ? 'medium' : o.risk ?? 'medium', risks, (value) => patch({ risk: value as Options['risk'] }))}
          <div className="kit-segment" role="group" aria-label={t('Zahlen', 'Numbers')}>
            <button type="button" disabled={disabled} aria-pressed={!random} onClick={() => setFixed(o.numbers ?? [])}>{t('Feste Zahlen', 'Fixed numbers')}</button>
            <button type="button" disabled={disabled} aria-pressed={random} onClick={() => setRandom(amount)}>{t('Jedes Mal neu', 'New each time')}</button>
          </div>
          {random
            ? <Row label={t('Wie viele Zahlen', 'How many numbers')}><Num of={[amount, setRandom]} min={1} max={KENO_PICK_MAX} label={t('Wie viele Zahlen', 'How many numbers')} disabled={disabled} /></Row>
            : <Tiles
                label={t('Zahlen für Keno', 'Numbers for Keno')} columns={8} count={40} first={1} max={KENO_PICK_MAX} picked={normalizeKenoPicks(o.numbers)} disabled={disabled} t={t}
                onChange={setFixed}
                empty={t('Ohne Auswahl spielt der Bot 8 zufällige Zahlen.', 'Without a choice the bot plays 8 random numbers.')}
              />}
        </>
      )
    }
    case 'bars': {
      const tiles = o.tiles ?? []
      return (
        <>
          {level('easy', 4)}
          <Tiles
            label={t('Felder für Bars', 'Tiles for Bars')} columns={6} count={30} first={0} shift={1} max={5} picked={tiles} disabled={disabled} t={t}
            onChange={(next) => patch({ tiles: [...next].sort((a, b) => a - b) })}
            empty={t('Ohne Auswahl ist das Feld jedes Mal zufällig.', 'Without a choice the tile is random each time.')}
          />
          {pays(tiles.length ? barsPayoutMulti(o.difficulty ?? 'easy', Math.min(5, tiles.length)) : null)}
        </>
      )
    }
    case 'dragon-tower': {
      const difficulty = o.difficulty ?? 'easy'
      const levels = normalizeEggLevels(o.eggLevels ?? o.eggs)
      const reached = levels.filter((value) => value != null).length
      return (
        <>
          {/* Die Zahl der Spalten hängt an der Schwierigkeit, alte Eier könnten danebenliegen */}
          {level('easy', 5, { eggLevels: [] })}
          <Tower levels={levels} columns={columnsForDifficulty(difficulty)} disabled={disabled} t={t} onChange={(eggLevels) => patch({ eggLevels })} />
          {pays(reached ? dragonTowerPayoutMulti(difficulty, reached) : null, t(`Auszahlung auf Ebene ${reached}`, `Payout at level ${reached}`))}
        </>
      )
    }
    case 'chicken':
    case 'pump': {
      const difficulty = o.difficulty ?? (slug === 'chicken' ? 'medium' : 'easy')
      const most = maxRoundsFor(slug, difficulty)
      const round = Math.min(most, Math.max(1, o.round ?? (slug === 'chicken' ? 5 : 1)))
      return (
        <>
          {level(difficulty, 4, { round: 1 })}
          <Row label={t('Auszahlen in Runde', 'Cash out in round')} unit={t(`von ${most}`, `of ${most}`)}><Num of={[round, (value) => patch({ round: value })]} min={1} max={most} label={t('Auszahlen in Runde', 'Cash out in round')} disabled={disabled} /></Row>
          {pays((slug === 'chicken' ? chickenPayoutMulti(difficulty, round) : null) ?? roundMultiplierFor(slug, difficulty, round))}
        </>
      )
    }
    case 'snakes': {
      const rolls = Math.min(5, Math.max(1, o.rollCount ?? o.rounds ?? 1))
      return (
        <>
          {level('easy')}
          {pick(t('Würfe je Einsatz', 'Rolls per bet'), String(rolls), [1, 2, 3, 4, 5].map((n) => [String(n), String(n)]), (value) => patch({ rollCount: Number(value), rounds: Number(value) }))}
        </>
      )
    }
    case 'wheel': {
      const segments = o.segments ?? 10
      return (
        <>
          {pick(t('Felder am Rad', 'Wheel segments'), String(segments), [...new Set([10, 20, 30, 40, 50, segments])].sort((a, b) => a - b).map((n) => [String(n), String(n)]), (value) => patch({ segments: Number(value) }))}
          {pick(t('Risiko', 'Risk'), o.risk ?? 'low', risks, (value) => patch({ risk: value as Options['risk'] }))}
        </>
      )
    }
    case 'flip':
      return <Guesses countKey="numberOfFlips" label={t('Würfe', 'Flips')} choices={[['heads', t('Kopf', 'Heads')], ['tails', t('Zahl', 'Tails')]]} options={o} patch={patch} disabled={disabled} t={t} />
    case 'rock-paper-scissors':
      return (
        <>
          <Guesses countKey="numberOfRounds" label={t('Runden', 'Rounds')} choices={[['rock', t('Stein', 'Rock')], ['paper', t('Papier', 'Paper')], ['scissors', t('Schere', 'Scissors')]]} options={o} patch={patch} disabled={disabled} t={t} />
          {pays(rpsPayoutMulti(o.numberOfRounds ?? o.guesses?.length ?? 1))}
        </>
      )
    case 'hilo': {
      const rank = o.startCardRank ?? ''
      return (
        <>
          <Row label={t('Runden bis zur Auszahlung', 'Rounds before cash-out')}><Num of={[o.hiloRounds ?? o.rounds ?? 1, (value) => patch({ hiloRounds: value, rounds: value })]} min={1} max={20} label={t('Runden bis zur Auszahlung', 'Rounds before cash-out')} disabled={disabled} /></Row>
          {!o.hiloPattern?.trim() && pick(t('Tipp', 'Guess'), o.hiloGuess ?? 'higher', [['higher', t('Höher', 'Higher')], ['lower', t('Tiefer', 'Lower')], ['equal', t('Gleich', 'Equal')]], (value) => patch({ hiloGuess: value as Options['hiloGuess'] }))}
          <label className="pult-set-field" title={t('0 tiefer, 1 höher, 2 gleich, 3 zufällig, 4 und 5 eher ungerade, 7 überspringen', '0 lower, 1 higher, 2 equal, 3 random, 4 and 5 odd bias, 7 skip')}>
            <span>{t('Eigene Abfolge (0 tiefer, 1 höher, 2 gleich, 3 zufällig, 7 überspringen)', 'Own sequence (0 lower, 1 higher, 2 equal, 3 random, 7 skip)')}</span>
            <input type="text" value={o.hiloPattern ?? ''} placeholder="1, 0, 2, 3" disabled={disabled} onChange={(event) => patch({ hiloPattern: event.target.value || undefined })} />
          </label>
          {/* Stake nimmt die erste Karte nur mit Wert und Farbe */}
          {pick(t('Erste Karte', 'First card'), rank, [['', t('zufällig', 'random')], ...['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((value): [string, string] => [value, value])], (value) => patch(value ? { startCardRank: value, startCardSuit: o.startCardSuit || 'H' } : { startCardRank: undefined, startCardSuit: undefined }))}
          {rank && pick(t('Farbe', 'Suit'), (o.startCardSuit ?? '').toUpperCase().slice(0, 1), [['C', t('♣ Kreuz', '♣ Clubs')], ['D', t('♦ Karo', '♦ Diamonds')], ['H', t('♥ Herz', '♥ Hearts')], ['S', t('♠ Pik', '♠ Spades')]], (value) => patch({ startCardSuit: value }))}
        </>
      )
    }
    case 'darts':
    case 'cases':
      return level('easy')
    case 'tarot':
      return (
        <>
          {level('medium')}
          <p>{t('Karten und Auszahlung: ', 'Cards and payout: ')}{tarotPayoutOptions().map((entry) => formatTimes(entry.multi)).join(', ')}</p>
        </>
      )
    case 'tome-of-life':
    case 'slots-scarab':
      return <Row label={t('Gewinnlinien', 'Paylines')}><Num of={[o.lines ?? 1, (lines) => patch({ lines })]} min={1} max={20} label={t('Gewinnlinien', 'Paylines')} disabled={disabled} /></Row>
    case 'packs':
      return <PacksSettings options={o} patch={patch} disabled={disabled} currency={currency} />
    default:
      return <p>{t('Dieses Spiel hat keine eigenen Einstellungen, es zählen nur Einsatz und Strategie.', 'This game has no settings of its own, only stake and strategy count.')}</p>
  }
}

interface TilesProps {
  label: string
  columns: number
  count: number
  /** Wert des ersten Felds */
  first: number
  /** Aufschlag für die Beschriftung, wenn die Werte bei 0 beginnen */
  shift?: number
  max: number
  picked: number[]
  /** Reihenfolge der Auswahl statt der Feldnummer zeigen */
  ordered?: boolean
  onChange: (next: number[]) => void
  empty: string
  disabled: boolean
  t: Translate
}

function drawFrom(values: number[], count: number): number[] {
  const pool = [...values]
  const next: number[] = []
  while (next.length < count && pool.length) next.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!)
  return next
}

function Tiles({ label, columns, count, first, shift = 0, max, picked, ordered, onChange, empty, disabled, t }: TilesProps) {
  const values = Array.from({ length: count }, (_, i) => i + first)
  return (
    <>
      <div className="kit-tiles" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {values.map((value) => {
          const at = picked.indexOf(value)
          const text = ordered ? (at >= 0 ? at + 1 : '') : value + shift
          return (
            <button key={value} type="button" aria-pressed={at >= 0} aria-label={String(value + (ordered ? 1 : shift))} disabled={disabled || (at < 0 && picked.length >= max)} onClick={() => onChange(at >= 0 ? picked.filter((entry) => entry !== value) : [...picked, value])}>
              {text}
            </button>
          )
        })}
      </div>
      <div className="kit-bar">
        <button type="button" className="pult-btn" disabled={disabled} onClick={() => onChange(drawFrom(values, max))}>{t(`${max} auslosen`, `Draw ${max}`)}</button>
        <button type="button" className="pult-btn is-quiet" disabled={disabled || !picked.length} onClick={() => onChange([])}>{t('Auswahl leeren', 'Clear choice')}</button>
      </div>
      <p>{picked.length ? t(`${picked.length} von ${max} gewählt.`, `${picked.length} of ${max} picked.`) : empty}</p>
    </>
  )
}

/** Turm von unten (Index 8) nach oben: eine Ebene geht erst auf, wenn die darunter gewählt ist. */
function Tower({ levels, columns, onChange, disabled, t }: { levels: Array<number | undefined>; columns: number; onChange: (next: Array<number | undefined>) => void; disabled: boolean; t: Translate }) {
  const top = levels.findIndex((value) => value != null)
  const choose = (level: number, column: number) => onChange(levels.map((value, i) => {
    if (i !== level) return levels[level] === column && i < level ? undefined : value
    return value === column ? undefined : column
  }))
  return (
    <>
      <div className="kit-tiles" role="group" aria-label={t('Ebenen für Dragon Tower', 'Levels for Dragon Tower')} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {levels.map((picked, level) => Array.from({ length: columns }, (_, column) => (
          <button
            key={`${level}-${column}`} type="button" aria-pressed={picked === column}
            aria-label={t(`Ebene ${9 - level}, Spalte ${column + 1}`, `Level ${9 - level}, column ${column + 1}`)}
            disabled={disabled || (picked == null && level !== (top === -1 ? 8 : top - 1))}
            onClick={() => choose(level, column)}
          >
            {column + 1}
          </button>
        )))}
      </div>
      <p>{t('Wähl von unten nach oben ein Feld je Ebene. Ganz oben wird ausgezahlt.', 'Pick one tile per level from the bottom up. The highest one cashes out.')}</p>
    </>
  )
}

function Guesses({ countKey, label, choices, options: o, patch, disabled, t }: {
  countKey: 'numberOfFlips' | 'numberOfRounds'
  label: string
  choices: Array<[string, string]>
  options: Options
  patch: (partial: Partial<Options>) => void
  disabled: boolean
  t: Translate
}): ReactNode {
  const first = o.guesses?.[0] ?? choices[0]![0]
  const count = Math.min(20, Math.max(1, o[countKey] ?? o.guesses?.length ?? 1))
  const guesses = Array.from({ length: count }, (_, i) => (o.repeatGuess ? first : o.guesses?.[i] ?? first))
  const set = (next: string[], repeatGuess = o.repeatGuess) => patch({ [countKey]: next.length, guesses: next, repeatGuess })
  return (
    <>
      <Row label={label}><Num of={[count, (value) => set(Array.from({ length: value }, (_, i) => guesses[i] ?? first))]} min={1} max={20} label={label} disabled={disabled} /></Row>
      <Check of={[Boolean(o.repeatGuess), (on) => set(on ? guesses.map(() => first) : guesses, on)]} label={t('Immer derselbe Tipp', 'Always the same guess')} disabled={disabled} />
      <ol className="kit-steps">
        {(o.repeatGuess ? [first] : guesses).map((guess, index) => (
          <li key={index}>
            <select aria-label={t(`Tipp ${index + 1}`, `Guess ${index + 1}`)} value={guess} disabled={disabled} onChange={(event) => set(guesses.map((old, i) => (o.repeatGuess || i === index ? event.target.value : old)))}>
              {choices.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
            </select>
          </li>
        ))}
      </ol>
    </>
  )
}
