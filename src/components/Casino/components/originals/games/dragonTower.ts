const LEVELS = 9


export function columnsForDifficulty(difficulty: string): number {

  const map: Record<string, number> = { easy: 4, medium: 3, hard: 2, expert: 3, master: 4 }

  return map[String(difficulty || 'easy').toLowerCase()] ?? 4

}



/** Column picks per tower level (index 0 = top, 8 = bottom start). */

export function normalizeEggLevels(raw: unknown): Array<number | undefined> {

  if (!Array.isArray(raw)) return Array(LEVELS).fill(undefined)

  const out: Array<number | undefined> = Array(LEVELS).fill(undefined)

  if (raw.length === LEVELS && raw.some((v) => v == null || typeof v === 'number')) {

    raw.forEach((v, i) => {

      if (i < LEVELS && typeof v === 'number' && Number.isFinite(v)) out[i] = v

    })

    return out

  }

  raw.forEach((v, i) => {

    if (typeof v === 'number' && Number.isFinite(v) && i < LEVELS) {

      out[LEVELS - 1 - i] = v % columnsForDifficulty('easy')

    }

  })

  return out

}



export function eggLevelsToApi(eggs: Array<number | undefined>): number[] {

  return eggs.filter((v): v is number => v != null && Number.isFinite(v))

}
