import tablesData from './rh-payout-tables.json'

export type RhPayoutOption = {
  label: string
  multi: number
  diamonds?: number
  mines?: number
  bars?: number
  stage?: number
  round?: number
}

export type RhPayoutVariant = {
  id: string
  label: string
  setup?: string
  mines?: number
  options: RhPayoutOption[]
}

export type RhPayoutGame = {
  type: 'variants' | 'levels'
  variants?: RhPayoutVariant[]
  options?: RhPayoutOption[]
}

type RhTables = { version: number; games: Record<string, RhPayoutGame> }

const TABLES = tablesData as RhTables

function gameTable(name: string): RhPayoutGame | null {
  return TABLES.games[name] ?? null
}

function variantById(table: RhPayoutGame, variantId: string): RhPayoutVariant | null {
  if (table.type !== 'variants') return null
  return table.variants?.find((v) => v.id === variantId) ?? null
}

export function listMinesPayoutOptions(mines: number): RhPayoutOption[] {
  return variantById(gameTable('Mines')!, String(mines))?.options ?? []
}

export function maxMinesDiamonds(mines: number): number {
  return Math.max(1, 25 - mines)
}

export function barsPayoutMulti(difficulty: string, barCount: number): number | null {
  const variant = variantById(gameTable('Bars')!, difficulty.toLowerCase())
  return variant?.options.find((o) => o.bars === barCount)?.multi ?? null
}

export function dragonTowerPayoutMulti(difficulty: string, stage: number): number | null {
  const variant = variantById(gameTable('Dragon Tower')!, difficulty.toLowerCase())
  return variant?.options.find((o) => o.stage === stage)?.multi ?? null
}

export function chickenPayoutMulti(difficulty: string, stage: number): number | null {
  const variant = variantById(gameTable('Chicken')!, difficulty.toLowerCase())
  return variant?.options.find((o) => o.stage === stage)?.multi ?? null
}

export function rpsPayoutMulti(round: number): number | null {
  const opts = gameTable('Rock Paper Scissors')?.options ?? []
  return opts.find((o) => o.round === round)?.multi ?? null
}

export function tarotPayoutOptions(): RhPayoutOption[] {
  return gameTable('Tarot')?.options ?? []
}
