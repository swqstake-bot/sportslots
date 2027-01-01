import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getT, useT } from '../../../../i18n/useT'
import { useStakeSiteStore } from '../../../../store/stakeSiteStore'
import { useUiStore } from '../../../../store/uiStore'
import { formatTarget, formatUsd, formatWhen } from '../../../Pult/pultFormat'
import { getHiddenForumPromoIds, isForumPromoLive, loadForumPromotions, setHiddenForumPromoId } from '../../api/forumPromotions'
import { isPromotionLive, loadStakeCmsPromotions, promotionTimeLeft } from '../../api/stakeCmsPromotions'
import { fetchWeeklyWrappedBoard } from '../../api/stakeWeeklyWrapped'
import type { CasinoChallengeSelection } from '../../types'
import { sendToHunt } from '../../utils/hunterInbox'
import { clearPromotionCompletions, getCompletedPromotionIds } from '../../utils/promoCompletion'
import { setPromotionWatcherCatalog, subscribePromotionCompletions, toggleWatchedPromotionCompletion } from '../../utils/promotionCompletionWatcher'

interface Game {
  slug: string
  name?: string
  thumbnailUrl?: string
  provider?: string
  providerName?: string
  available?: boolean
  targetMultiplier?: number
  luckyWin?: { user?: string | null; multiplier?: number }
  bigWin?: { user?: string | null; valueUsd?: number }
  leaderboardSource?: string
}

interface CasinoPromo {
  slug: string
  kind: string
  title: string
  summary?: string
  imageUrl?: string | null
  url: string
  prizePool?: string | null
  minBetUsd?: number | null
  games: Game[]
  requiredGames?: number | null
}

interface ForumPromo {
  id: string
  title: string
  url: string
  endsAt?: string | null
  imageUrl?: string | null
  prize?: { amount?: string | null; label?: string | null }
  games: Game[]
  targetMultiplier?: number | null
  minBetUsd?: number | null
  requirement?: string | null
  boardName?: string
  ranking?: { paidPlaces?: number } | null
}

interface BoardRow { position: number; username: string; payoutMultiplier?: number; profitValue?: number }
interface WrappedSlot { slug: string; name: string; thumbnailUrl?: string | null; top?: BoardRow[]; topProfit?: BoardRow[]; error?: string | null }

/** Einheitliche Sicht auf Aktionen von Stake und aus dem Forum. */
interface Promo {
  key: string
  title: string
  url: string
  imageUrl?: string | null
  live: boolean
  endsInMs: number | null
  facts: string[]
  text?: string | null
  race: boolean
  minBetUsd: number | null
  games: Game[]
}

/** Gespielt wird nie unter diesem Betrag, weil Stake kleinere Einsätze für Aktionen nicht zählt. */
const SMALLEST_STAKE_USD = 0.09

const gameKey = (promo: Promo, game: Game) => `${promo.key}:${game.slug || ''}`.toLowerCase()
const canPlay = (game: Game) => Boolean(game.available && game.slug)
const openExternal = (url: string) => void window.electronAPI?.invoke('open-external', url).catch(() => {})

/** Ziel eines Slots: fester Wert der Aktion oder der Führende der Bestenliste. */
function targetOf(promo: Pick<Promo, 'race'> & { targetMultiplier?: number | null }, game: Game): number | null {
  const candidates = promo.race ? [game.luckyWin?.multiplier, game.targetMultiplier] : [game.targetMultiplier, promo.targetMultiplier]
  return candidates.map(Number).find((value) => value > 0) ?? null
}

/** „3 Tage 4 Std“, „2 Std 10 Min“, „5 Min“. */
function remainingTime(ms: number): string {
  const t = getT()
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const unit = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  if (days) return `${unit(days, t('Tag', 'day'), t('Tage', 'days'))} ${hours} ${t('Std', 'h')}`
  if (hours) return `${hours} ${t('Std', 'h')} ${minutes % 60} ${t('Min', 'min')}`
  return `${minutes} ${t('Min', 'min')}`
}

function useDone() {
  const [done, setDone] = useState<Set<string>>(getCompletedPromotionIds)
  useEffect(
    () =>
      subscribePromotionCompletions((key: string, entry: unknown) =>
        setDone((prev) => {
          const id = key.toLowerCase()
          if (prev.has(id) === Boolean(entry)) return prev
          const next = new Set(prev)
          if (entry) next.add(id)
          else next.delete(id)
          return next
        })
      ),
    []
  )
  const reset = () => {
    clearPromotionCompletions()
    setDone(new Set())
  }
  return { done, reset }
}

/** Lädt beim Öffnen und auf Knopfdruck. Nach einem Fehler bleibt die letzte Liste stehen. */
function useLoaded<T>(load: (force: boolean) => Promise<{ items: T[]; at: number; error?: string }>, enabled: boolean) {
  const [state, setState] = useState<{ items: T[]; at: number; error: string; loading: boolean }>({ items: [], at: 0, error: '', loading: false })
  const reload = useCallback(
    async (force: boolean) => {
      if (!enabled) return
      setState((prev) => ({ ...prev, loading: true, error: '' }))
      try {
        const { items, at, error } = await load(force)
        setState({ items, at, error: error || '', loading: false })
      } catch (e) {
        setState((prev) => ({ ...prev, loading: false, error: e instanceof Error ? e.message : String(e) }))
      }
    },
    [load, enabled]
  )
  useEffect(() => {
    // Nicht im selben Zug wie das Einblenden: das Laden setzt gleich den nächsten Zustand.
    const timer = setTimeout(() => void reload(false), 0)
    return () => clearTimeout(timer)
  }, [reload])
  return { ...state, reload }
}

interface PromotionsViewProps {
  accessToken: string
  webSlots: any[]
  source?: 'casino' | 'forum'
  onSelectChallenge?: (challenge: CasinoChallengeSelection) => void
  /** Einsätze eines Forum-Threads im Prüfbereich laden. */
  onCheckThread?: (url: string) => void
}

export const PromotionsView = memo(function PromotionsView({ accessToken, webSlots, source = 'casino', onSelectChallenge, onCheckThread }: PromotionsViewProps) {
  const t = useT()
  const site = useStakeSiteStore((s) => s.preferredSite)
  const isForum = source === 'forum'
  const webSlotsRef = useRef(webSlots)
  useEffect(() => {
    webSlotsRef.current = webSlots
  }, [webSlots])

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])

  const load = useCallback(
    async (force: boolean) => {
      const options = { site, webSlots: webSlotsRef.current, force }
      const payload = (await (isForum ? loadForumPromotions(options) : loadStakeCmsPromotions(options))) as { promotions?: unknown[]; fetchedAt?: number; error?: string }
      return { items: (payload?.promotions ?? []) as Array<CasinoPromo | ForumPromo>, at: Number(payload?.fetchedAt) || Date.now(), error: payload?.error }
    },
    [isForum, site]
  )
  const { items, at, error, loading, reload } = useLoaded(load, Boolean(accessToken))
  useEffect(() => {
    if (!isForum && items.length) setPromotionWatcherCatalog(items)
  }, [isForum, items])

  const { done, reset } = useDone()
  const [hidden, setHidden] = useState<Record<string, boolean>>(getHiddenForumPromoIds)
  const [showEnded, setShowEnded] = useState(false)

  const promos = useMemo(() => {
    const list = items.map((item): Promo & { targetMultiplier?: number | null; id?: string } => {
      const stake = Number(item.minBetUsd) > 0 ? Number(item.minBetUsd) : null
      const facts = [stake ? t(`ab ${formatUsd(stake)} Einsatz`, `from ${formatUsd(stake)} stake`) : '']
      if ('slug' in item) {
        if (item.prizePool) facts.unshift(t(`${item.prizePool} Preisgeld`, `${item.prizePool} prize pool`))
        if (Number(item.requiredGames) > 1) facts.push(t(`${item.requiredGames} Slots nötig`, `${item.requiredGames} slots needed`))
        return { key: item.slug, title: item.title, url: item.url, imageUrl: item.imageUrl, live: isPromotionLive(item, now), endsInMs: promotionTimeLeft(item, now), facts: facts.filter(Boolean), text: item.summary, race: item.kind === 'leaderboard-race', minBetUsd: stake, games: item.games }
      }
      const prize = item.prize?.amount || item.prize?.label
      if (prize) facts.unshift(t(`${prize} Preisgeld`, `${prize} prize pool`))
      if (item.ranking?.paidPlaces) facts.push(t(`${item.ranking.paidPlaces} Plätze bezahlt`, `${item.ranking.paidPlaces} places paid`))
      if (item.boardName) facts.push(item.boardName)
      return { id: item.id, key: `forum:${item.id}`, title: item.title, url: item.url, imageUrl: item.imageUrl, live: isForumPromoLive(item, now), endsInMs: item.endsAt ? Date.parse(item.endsAt) - now : null, facts: facts.filter(Boolean), text: item.requirement, race: false, minBetUsd: stake, games: item.games, targetMultiplier: item.targetMultiplier }
    })
    return list.sort((a, b) => Number(b.live) - Number(a.live) || (a.endsInMs ?? Infinity) - (b.endsInMs ?? Infinity))
  }, [items, now, t])

  const visible = promos.filter((promo) => !promo.id || !hidden[promo.id])
  const hiddenCount = promos.length - visible.length
  const endedCount = visible.filter((promo) => !promo.live).length
  const shown = visible.filter((promo) => promo.live || showEnded)

  const hunt = (promo: Promo, games: Game[]) => {
    const list = games.filter((game) => canPlay(game) && (promo.race || targetOf(promo, game)))
    if (!list.length) return
    sendToHunt({
      promoSource: promo.key,
      minBetUsd: Math.max(SMALLEST_STAKE_USD, promo.minBetUsd ?? 0),
      games: list.map((game) => ({
        challengeId: `promo:${gameKey(promo, game)}`,
        gameSlug: game.slug.toLowerCase(),
        gameName: game.name || game.slug,
        providerId: game.provider || 'stakeEngine',
        targetMultiplier: targetOf(promo, game),
        beatLeader: promo.race,
      })),
    })
    const ui = useUiStore.getState()
    ui.setCurrentView('casino')
    ui.setCasinoMode('challengeHub')
    window.dispatchEvent(new CustomEvent('challenge-hub-open-tab', { detail: { tab: 'casino' } }))
  }
  const play = (promo: Promo, game: Game) => {
    if (promo.race || targetOf(promo, game)) hunt(promo, [game])
    else onSelectChallenge?.({ gameSlug: game.slug, gameName: game.name || game.slug, minBetUsd: promo.minBetUsd ?? undefined })
  }

  return (
    <div className="kit kit-main">
      <section className="kit-panel">
        <div className="kit-head">
          <h2>{isForum ? t('Wettbewerbe im Forum', 'Forum competitions') : t('Aktionen auf Stake', 'Promotions on Stake')}{shown.length > 0 && <small>{shown.length}</small>}</h2>
          {at > 0 && !loading && <span className="kit-note">{t('Stand', 'As of')} {formatWhen(at)}</span>}
          {done.size > 0 && <button type="button" className="pult-btn is-quiet" title={t('Entfernt alle Häkchen', 'Removes all check marks')} onClick={reset}>{t('Häkchen zurücksetzen', 'Reset check marks')}</button>}
          <button type="button" className="pult-btn is-quiet" disabled={loading || !accessToken} onClick={() => void reload(true)}>{loading ? t('Lädt', 'Loading') : t('Neu laden', 'Reload')}</button>
        </div>
        {error && <p className="kit-alert">{t('Die Aktionen konnten nicht geladen werden', 'The promotions could not be loaded')}: {error}</p>}
        {shown.length === 0 && !error && (
          <p className="kit-empty">
            {!loading
              ? t('Gerade läuft keine Aktion.', 'No promotion is running right now.')
              : isForum
                ? t('Das Forum wird durchsucht. Beim ersten Mal kann sich ein Fenster öffnen, es schließt sich von selbst.', 'Searching the forum. A window may open the first time, it closes on its own.')
                : t('Die Aktionen werden geladen.', 'Loading promotions.')}
          </p>
        )}
        {(endedCount > 0 || hiddenCount > 0) && (
          <div className="kit-bar">
            {endedCount > 0 && <label className="kit-tick"><input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} />{t(`Beendete zeigen (${endedCount})`, `Show ended (${endedCount})`)}</label>}
            {hiddenCount > 0 && <button type="button" className="kit-link" onClick={() => { for (const promo of promos) if (promo.id && hidden[promo.id]) setHidden(setHiddenForumPromoId(promo.id, false)) }}>{t(`${hiddenCount} ausgeblendete wieder zeigen`, `Show ${hiddenCount} hidden again`)}</button>}
          </div>
        )}
      </section>

      {shown.map((promo) => {
        const allKey = `all:${promo.key}`.toLowerCase()
        const allDone = done.has(allKey)
        const isDone = (game: Game) => allDone || done.has(gameKey(promo, game))
        const playable = promo.games.filter((game) => canPlay(game) && (promo.race || targetOf(promo, game)))
        const open = playable.filter((game) => !isDone(game))
        const ends = !promo.live ? t('Beendet', 'Ended') : promo.endsInMs != null ? t(`Noch ${remainingTime(promo.endsInMs)}`, `${remainingTime(promo.endsInMs)} left`) : t('Läuft', 'Live')
        return (
          <section key={promo.key} className="kit-panel promo-card">
            <div className="kit-head">
              {promo.imageUrl && <img src={promo.imageUrl} alt="" loading="lazy" />}
              <h2>{promo.title}<small>{[ends, ...promo.facts].join(', ')}</small></h2>
              {playable.length > 1 && <button type="button" className="pult-btn is-primary" onClick={() => hunt(promo, open.length ? open : playable)}>{open.length && open.length < playable.length ? t(`${open.length} offene jagen`, `Hunt ${open.length} open`) : t('Alle jagen', 'Hunt all')}</button>}
              {promo.id && onCheckThread && <button type="button" className="pult-btn is-quiet" onClick={() => onCheckThread(promo.url)}>{t('Einsätze prüfen', 'Check bets')}</button>}
              <button type="button" className="pult-btn is-quiet" onClick={() => openExternal(promo.url)}>{promo.id ? t('Im Forum öffnen', 'Open in forum') : t('Auf Stake öffnen', 'Open on Stake')}</button>
              {promo.id && <button type="button" className="pult-btn is-quiet" onClick={() => setHidden(setHiddenForumPromoId(promo.id, true))}>{t('Ausblenden', 'Hide')}</button>}
            </div>
            {promo.text && <p className="kit-note">{promo.text}</p>}
            {promo.race && <p className="kit-note">{t('Ziel ist jeweils der höchste Multiplikator auf der Bestenliste des Slots.', 'The target is the highest multiplier on the leaderboard of each slot.')}</p>}
            <label className="kit-tick"><input type="checkbox" checked={allDone} onChange={() => toggleWatchedPromotionCompletion(allKey, { note: promo.title })} />{t('Aktion erledigt', 'Promotion done')}</label>
            {promo.games.length > 0 && (
              <div className="kit-games promo-games">
                {promo.games.map((game, index) => (
                  <GameTile
                    key={game.slug || index}
                    game={game}
                    race={promo.race}
                    target={targetOf(promo, game)}
                    done={isDone(game)}
                    lockDone={allDone}
                    canOpen={Boolean(onSelectChallenge)}
                    onPlay={() => play(promo, game)}
                    onDone={() => toggleWatchedPromotionCompletion(gameKey(promo, game), { note: game.name || game.slug })}
                  />
                ))}
              </div>
            )}
          </section>
        )
      })}

      {!isForum && <WeeklyWrapped accessToken={accessToken} site={site} />}
    </div>
  )
})

function GameTile({ game, race, target, done, lockDone, canOpen, onPlay, onDone }: { game: Game; race: boolean; target: number | null; done: boolean; lockDone: boolean; canOpen: boolean; onPlay: () => void; onDone: () => void }) {
  const t = useT()
  const name = game.name || game.slug || 'Slot'
  const huntable = race || target != null
  const leader = [
    game.luckyWin?.user ? t(`Höchster Multiplikator: ${game.luckyWin.user}`, `Highest multiplier: ${game.luckyWin.user}`) : '',
    Number(game.bigWin?.valueUsd) > 0 ? t(`Größter Gewinn: ${formatUsd(Number(game.bigWin?.valueUsd))}`, `Biggest win: ${formatUsd(Number(game.bigWin?.valueUsd))}`) : '',
  ].filter(Boolean).join('\n')
  return (
    <div className={done ? 'is-done' : undefined}>
      <button
        type="button"
        disabled={!canPlay(game) || (!huntable && !canOpen)}
        title={[!canPlay(game) ? t('Hier nicht spielbar', 'Not playable here') : huntable ? t(`${name} jagen`, `Hunt ${name}`) : t('Ziel unbekannt, öffnet den Slot', 'Target unknown, opens the slot'), leader].filter(Boolean).join('\n')}
        onClick={onPlay}
      >
        {game.thumbnailUrl ? <img src={game.thumbnailUrl} alt="" loading="lazy" /> : <span className="promo-blank" />}
        <span>{name}</span>
      </button>
      <label className="kit-tick">
        <input type="checkbox" checked={done} disabled={lockDone} aria-label={t(`${name} erledigt`, `${name} done`)} title={t('Erledigt', 'Done')} onChange={onDone} />
        {target ? `${race ? '>' : ''}${formatTarget(target)}` : race ? t('Noch kein Eintrag', 'No entry yet') : t('Ziel unbekannt', 'Target unknown')}
      </label>
    </div>
  )
}

function WeeklyWrapped({ accessToken, site }: { accessToken: string; site: string }) {
  const t = useT()
  const load = useCallback(async (force: boolean) => {
    const board = await fetchWeeklyWrappedBoard({ locale: 'en', concurrency: 4, force })
    return { items: (board?.slots ?? []) as WrappedSlot[], at: Number(board?.fetchedAt) || Date.now() }
  }, [])
  const { items, at, error, loading, reload } = useLoaded(load, Boolean(accessToken))
  const user = (row: BoardRow) => (row.username && row.username !== 'hidden' ? row.username : t('Anonym', 'Hidden'))
  const places = (rows: BoardRow[] | undefined, value: (row: BoardRow) => number, format: (n: number) => string) => {
    const filled = (rows ?? []).filter((row) => value(row) > 0).slice(0, 3)
    return filled.length ? filled.map((row) => <div key={row.position}>{format(value(row))} <small>{user(row)}</small></div>) : '—'
  }

  return (
    <section className="kit-panel">
      <div className="kit-head">
        <h2>Weekly Wrapped</h2>
        {at > 0 && !loading && <span className="kit-note">{t('Stand', 'As of')} {formatWhen(at)}</span>}
        <button type="button" className="pult-btn is-quiet" disabled={loading || !accessToken} onClick={() => void reload(true)}>{loading ? t('Lädt', 'Loading') : t('Neu laden', 'Reload')}</button>
        <button type="button" className="pult-btn is-quiet" onClick={() => openExternal(`https://stake.${site === 'eu' ? 'eu' : 'com'}/en/promotions/promotion/weekly-wrapped`)}>{t('Auf Stake öffnen', 'Open on Stake')}</button>
      </div>
      {error && <p className="kit-alert">{t('Weekly Wrapped konnte nicht geladen werden', 'Weekly Wrapped could not be loaded')}: {error}</p>}
      {items.length === 0 ? (
        !error && <p className="kit-empty">{loading ? t('Die Bestenlisten werden geladen.', 'Loading the leaderboards.') : t('Keine Slots gefunden.', 'No slots found.')}</p>
      ) : (
        <div className="kit-scroll">
          <table className="kit-table">
            <thead><tr><th>Slot</th><th>{t('Höchste Multiplikatoren', 'Highest multipliers')}</th><th>{t('Größte Gewinne', 'Biggest wins')}</th></tr></thead>
            <tbody>
              {items.map((slot) => (
                <tr key={slot.slug}>
                  <td>{slot.name || slot.slug}{slot.error && <small>{t('Bestenliste nicht geladen', 'Leaderboard not loaded')}</small>}</td>
                  <td>{places(slot.top, (row) => Number(row.payoutMultiplier) || 0, formatTarget)}</td>
                  <td>{places(slot.topProfit, (row) => Number(row.profitValue) || 0, formatUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
