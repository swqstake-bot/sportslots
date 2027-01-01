const MAX_POINTS = 80

/** Verlauf als SVG-Punkte. Lange Verläufe werden ausgedünnt, der letzte Punkt bleibt immer. */
export function sparkline(values: number[], width: number, height: number): { points: string; zero: number } {
  const pad = 3
  const step = Math.max(1, Math.ceil(values.length / MAX_POINTS))
  const picked = values.filter((_, i) => i % step === 0 || i === values.length - 1)
  const min = Math.min(0, ...picked)
  const max = Math.max(0, ...picked)
  const span = max - min
  const y = (v: number) => (span > 0 ? pad + ((max - v) / span) * (height - 2 * pad) : height / 2)
  const points = (picked.length > 1 ? picked : [0, 0])
    .map((v, i, all) => `${((i / (all.length - 1)) * width).toFixed(1)},${y(v).toFixed(1)}`)
    .join(' ')
  return { points, zero: Number(y(0).toFixed(1)) }
}
