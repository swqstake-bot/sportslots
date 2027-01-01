import { useT } from '../../../../../i18n/useT'

/** Gewählte und gezogene Zahlen, Treffer hervorgehoben. */
export default function KenoBetNumbers({ picks = [], drawn = [] }: { picks?: number[]; drawn?: number[] }) {
  const t = useT()
  const hits = new Set(picks.filter((n) => drawn.includes(n)))
  const line = (numbers: number[]) => [...numbers].sort((a, b) => Number(hits.has(b)) - Number(hits.has(a)) || a - b).map((n) => <span key={n} className={hits.has(n) ? 'is-hit' : undefined}>{n}</span>)
  return (
    <span className="kit-balls" title={t(`${hits.size} Treffer`, `${hits.size} hits`)}>
      <span>{line(picks)}</span>
      <small>{t('gezogen', 'drawn')}</small>
      <span>{line(drawn)}</span>
    </span>
  )
}
