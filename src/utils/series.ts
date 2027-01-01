/** Verlauf mit fester Obergrenze: wird er zu lang, bleibt jeder zweite Punkt. Der letzte Wert stimmt immer. */
export interface Series { values: number[]; every: number; seen: number }

const MAX_POINTS = 800

export const emptySeries = (): Series => ({ values: [0], every: 1, seen: 0 })

export function addToSeries(series: Series, value: number): Series {
  const seen = series.seen + 1
  // Zwischen zwei festen Punkten wandert nur der letzte mit.
  const values = series.seen % series.every === 0 ? [...series.values, value] : [...series.values.slice(0, -1), value]
  return values.length <= MAX_POINTS
    ? { values, every: series.every, seen }
    : { values: values.filter((_, i) => i % 2 === 0 || i === values.length - 1), every: series.every * 2, seen }
}
