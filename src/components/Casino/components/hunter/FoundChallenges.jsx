import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useT } from '../../../../i18n/useT'
import { formatClock, formatCount, formatTarget, formatUsd } from '../../../Pult/pultFormat'
import { difficultySortScore } from '../../utils/challengeDifficulty'
import ChallengeDifficultyBadge from '../challengeHub/ChallengeDifficultyBadge'

const ROW_HEIGHT = 58

const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)
const SORTS = {
  'prize-desc': (a, b) => b.prizeUsd - a.prizeUsd,
  'prize-asc': (a, b) => a.prizeUsd - b.prizeUsd,
  'stake-asc': (a, b) => a.minBet - b.minBet,
  'stake-desc': (a, b) => b.minBet - a.minBet,
  'target-asc': (a, b) => a.target - b.target,
  'target-desc': (a, b) => b.target - a.target,
}

/** Alle Challenges von Stake mit Suche und Sortierung. `view(c)` liefert Preis und Stand einer Challenge. */
export function FoundChallenges({ challenges, view, loading, error, lastRefresh, onRefresh, matching, onQueueMatching, onQueue, onOpenSlot, difficulty, difficultyLoading, onAnalyze }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('prize-desc')
  const [onlyMatching, setOnlyMatching] = useState(false)
  const scrollRef = useRef(null)

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = challenges
      .map((c) => ({ c, ...view(c), target: number(c.targetMultiplier), minBet: number(c.minBetUsd) }))
      .filter((row) => (!onlyMatching || row.eligible) && (!q || `${row.name} ${row.slug}`.toLowerCase().includes(q)))
    if (SORTS[sort]) return list.sort(SORTS[sort])
    const sign = sort === 'difficulty-hard' ? 1 : -1
    return list.sort((a, b) => {
      const left = difficultySortScore(difficulty[a.c.id])
      const right = difficultySortScore(difficulty[b.c.id])
      if (left < 0 || right < 0) return left < 0 && right < 0 ? b.prizeUsd - a.prizeUsd : left < 0 ? 1 : -1
      return sign * (left - right)
    })
  }, [challenges, view, search, sort, onlyMatching, difficulty])

  // Nach Schwierigkeit sortieren heißt: die obersten Einträge nach und nach prüfen.
  const byDifficulty = sort.startsWith('difficulty')
  const rowsRef = useRef(rows)
  useEffect(() => {
    rowsRef.current = rows
  })
  useEffect(() => {
    if (!byDifficulty) return
    const timers = rowsRef.current.slice(0, 6).map((row, i) => setTimeout(() => onAnalyze(row.c), i * 1200))
    return () => timers.forEach(clearTimeout)
  }, [byDifficulty, challenges.length, onAnalyze])

  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => ROW_HEIGHT, overscan: 6 })

  const state = (row) => {
    if (row.closed) return t('Beendet', 'Closed')
    if (row.running) return row.running > 1 ? t(`Läuft ${row.running}×`, `Running ${row.running}×`) : t('Läuft', 'Running')
    if (row.queued) return t('Wartet', 'Queued')
    return row.eligible ? t('Passt', 'Matches') : t('Außerhalb der Filter', 'Outside the filters')
  }

  return (
    <section className="kit-panel">
      <div className="kit-head">
        <h2>Challenges{challenges.length > 0 && <small>{formatCount(rows.length)} {t('von', 'of')} {formatCount(challenges.length)}</small>}</h2>
        {lastRefresh && !loading && <span className="kit-note">{t('Stand', 'As of')} {formatClock(lastRefresh)}</span>}
        <button type="button" className="pult-btn is-quiet" disabled={loading} onClick={onRefresh}>
          {loading ? t('Lädt', 'Loading') : challenges.length ? t('Neu laden', 'Reload') : t('Laden', 'Load')}
        </button>
      </div>
      {error && <p className="kit-alert">{t('Die Challenges konnten nicht geladen werden', 'The challenges could not be loaded')}: {error}</p>}
      {challenges.length > 0 && (
        <div className="kit-bar">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Slot suchen', 'Search slot')} aria-label={t('Slot suchen', 'Search slot')} />
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('Sortierung', 'Sort order')}>
            <option value="prize-desc">{t('Höchster Preis', 'Highest prize')}</option>
            <option value="prize-asc">{t('Niedrigster Preis', 'Lowest prize')}</option>
            <option value="stake-asc">{t('Kleinster Einsatz', 'Lowest stake')}</option>
            <option value="stake-desc">{t('Größter Einsatz', 'Highest stake')}</option>
            <option value="target-asc">{t('Kleinstes Ziel', 'Lowest target')}</option>
            <option value="target-desc">{t('Größtes Ziel', 'Highest target')}</option>
            <option value="difficulty-easy">{t('Leichteste zuerst', 'Easiest first')}</option>
            <option value="difficulty-hard">{t('Schwerste zuerst', 'Hardest first')}</option>
          </select>
          <label className="kit-tick">
            <input type="checkbox" checked={onlyMatching} onChange={(e) => setOnlyMatching(e.target.checked)} />
            {t('Nur passende', 'Only matching')}
          </label>
          <button type="button" className="pult-btn is-quiet" disabled={matching === 0} onClick={onQueueMatching}>
            {matching > 0 ? t(`${matching} passende einreihen`, `Queue ${matching} matching`) : t('Passende einreihen', 'Queue matching')}
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="kit-empty">
          {challenges.length === 0
            ? t('Lade die Challenges oder starte die Jagd, dann werden sie automatisch geladen.', 'Load the challenges or start the hunt to load them automatically.')
            : t('Keine Challenge passt zu Suche und Auswahl.', 'No challenge matches the search and selection.')}
        </p>
      ) : (
        <div className="kit-scroll hunt-list" ref={scrollRef}>
          <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
            {virtual.getVirtualItems().map((item) => {
              const row = rows[item.index]
              if (!row) return null
              return (
                <div key={row.c.id} className="hunt-row" style={{ height: ROW_HEIGHT, transform: `translateY(${item.start}px)` }}>
                  <span><strong>{row.name}</strong><small>{state(row)}</small></span>
                  <span><strong>{formatTarget(row.target)}</strong><small>{t('ab', 'from')} {formatUsd(row.minBet)}</small></span>
                  <span>{row.prize !== '—' && <><strong>{row.prize}</strong><small>{row.prizeHint || t('Preis', 'Prize')}</small></>}</span>
                  <ChallengeDifficultyBadge assessment={difficulty[row.c.id]} loading={difficultyLoading.has(row.c.id)} onAnalyze={() => onAnalyze(row.c, { force: true })} />
                  <button type="button" className="pult-btn is-quiet" disabled={row.closed} onClick={() => onQueue(row.c)}>{t('Einreihen', 'Queue')}</button>
                  {onOpenSlot && <button type="button" className="kit-link" onClick={() => onOpenSlot(row.c)}>{t('Im Slot öffnen', 'Open in slot')}</button>}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
