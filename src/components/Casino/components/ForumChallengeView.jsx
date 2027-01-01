import { useCallback, useEffect, useMemo, useState } from 'react'
import { useT } from '../../../i18n/useT'
import { useStakeSiteStore } from '../../../store/stakeSiteStore'
import { useUserStore } from '../../../store/userStore'
import { CurrencyPick, Num, Row } from '../../Pult/kit'
import { formatCount, formatFine, formatTimes } from '../../Pult/pultFormat'
import { loadForumBets, retryForumPages, scrapeForumBets } from '../api/forumScraper'
import { buildSelectableCurrencyOptions } from '../constants/currencies'

const URL_KEY = 'slotbot_forum_last_url'
const ROWS = 200

const readUrl = () => {
  try {
    return localStorage.getItem(URL_KEY) || ''
  } catch {
    return ''
  }
}
const copy = (text) => navigator.clipboard?.writeText(text).catch(() => {})
const multi = (bet) => Number(bet.payoutMultiplier) || 0

/** Einsätze eines Forum-Threads laden und nach Multiplikator ordnen. `startUrl` lädt sofort. */
export default function ForumChallengeView({ accessToken = '', webSlots = [], startUrl = '', onSelectChallenge }) {
  const t = useT()
  const [url, setUrl] = useState(() => startUrl || readUrl())
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [bets, setBets] = useState([])
  const [problems, setProblems] = useState([])
  /** Zuletzt geladener Thread: das Eingabefeld kann inzwischen geändert sein. */
  const [thread, setThread] = useState({ url: '', found: 0, pages: 0 })
  const [allRows, setAllRows] = useState(false)
  const [login, setLogin] = useState(false)
  const busy = progress !== null
  const canLogin = Boolean(window.electronAPI?.forumOpenLogin)

  const checkLogin = useCallback(async () => {
    const status = await window.electronAPI?.forumSessionStatus?.().catch(() => null)
    setLogin(Boolean(status?.hasCookies))
  }, [])
  useEffect(() => {
    const timer = setTimeout(checkLogin, 0)
    return () => clearTimeout(timer)
  }, [checkLogin])

  const onProgress = (done, total, label) => setProgress(label || (total ? `${done}/${total}` : ''))

  const load = async (target) => {
    if (!target.includes('stakecommunity.com/topic/')) return setError(t('Das ist kein Link zu einem Thread auf stakecommunity.com.', 'This is not a link to a thread on stakecommunity.com.'))
    if (!accessToken) return setError(t('Du bist nicht bei Stake angemeldet.', 'You are not signed in to Stake.'))
    setError('')
    setProgress('')
    try {
      localStorage.setItem(URL_KEY, target)
    } catch {
      /* Speicher voll */
    }
    try {
      const result = await scrapeForumBets(target, accessToken, { onProgress })
      setBets(result.bets)
      setProblems(result.problems || [])
      setThread({ url: target, found: result.totalScraped, pages: result.totalPages || 0 })
    } catch (e) {
      setBets([])
      setProblems([])
      setError(e?.message || String(e))
    } finally {
      setProgress(null)
      void checkLogin()
    }
  }
  const [autoLoad, setAutoLoad] = useState(Boolean(startUrl))
  useEffect(() => {
    if (!autoLoad) return
    const timer = setTimeout(() => {
      setAutoLoad(false)
      void load(startUrl)
    }, 0)
    return () => clearTimeout(timer)
  })

  const retry = async (request, keep) => {
    setError('')
    setProgress('')
    try {
      const result = await request
      setBets((prev) => {
        const known = new Set(prev.map((bet) => bet.id || bet.iid))
        return [...prev, ...result.bets.filter((bet) => !known.has(bet.id || bet.iid))]
      })
      setProblems((prev) => {
        const seen = new Set()
        return [...prev.filter(keep), ...result.problems].filter((p) => {
          const key = `${p.type}|${p.where}|${p.message}`
          return !seen.has(key) && seen.add(key)
        })
      })
      if (result.totalScraped) setThread((prev) => ({ ...prev, found: prev.found + result.totalScraped }))
    } catch (e) {
      setError(e?.message || String(e))
    } finally {
      setProgress(null)
    }
  }
  const failedBets = problems.filter((p) => p.type === 'bet').map((p) => p.where)
  const failedPages = [...new Set(problems.filter((p) => p.page).map((p) => p.page))].sort((a, b) => a - b)

  const sorted = useMemo(() => [...bets].sort((a, b) => multi(b) - multi(a)), [bets])
  /** Slot, auf dem fast alle Einsätze liegen. */
  const game = useMemo(() => {
    const counts = new Map()
    for (const bet of bets) counts.set(bet.gameName, (counts.get(bet.gameName) || 0) + 1)
    const [name, count] = [...counts].sort((a, b) => b[1] - a[1])[0] || []
    return name && count >= bets.length * 0.9 ? bets.find((bet) => bet.gameName === name) : null
  }, [bets])
  const amount = (value, bet) => `${formatFine(Number(value) || 0)} ${String(bet.currency || '').toUpperCase()}`

  return (
    <section className="kit kit-panel">
      <div className="kit-head">
        <h2>{t('Einsätze eines Threads prüfen', 'Check the bets of a thread')}</h2>
        {canLogin && (
          <button
            type="button"
            className="pult-btn is-quiet"
            title={t('Nötig, wenn das Forum die Seiten nicht ausliefert.', 'Needed when the forum does not deliver the pages.')}
            onClick={async () => {
              await window.electronAPI.forumOpenLogin()
              setTimeout(checkLogin, 2500)
            }}
          >
            {login ? t('Forum-Anmeldung erneuern', 'Renew forum sign-in') : t('Im Forum anmelden', 'Sign in to the forum')}
          </button>
        )}
      </div>
      <form className="kit-bar" onSubmit={(e) => { e.preventDefault(); void load(url.trim()) }}>
        <input type="url" value={url} disabled={busy} placeholder="https://stakecommunity.com/topic/…" aria-label={t('Link zum Thread', 'Thread link')} onChange={(e) => { setUrl(e.target.value); setError('') }} />
        <button type="submit" className="pult-btn is-primary" disabled={busy || !url.trim()}>{busy ? t('Lädt', 'Loading') : t('Einsätze laden', 'Load bets')}</button>
      </form>
      {busy && progress && <p className="kit-note" role="status">{progress}</p>}
      {error && <p className="kit-alert">{error}</p>}

      {sorted.length > 0 && (
        <>
          <div className="kit-bar">
            <span className="kit-note">
              {t(`${formatCount(sorted.length)} Einsätze`, `${formatCount(sorted.length)} bets`)}
              {thread.found > sorted.length && t(` von ${formatCount(thread.found)} gefundenen Bet-IDs`, ` of ${formatCount(thread.found)} bet IDs found`)}
              {thread.pages > 1 && t(` auf ${thread.pages} Seiten`, ` on ${thread.pages} pages`)}
            </span>
            {game?.gameSlug && onSelectChallenge && (
              <button type="button" className="pult-btn is-quiet" onClick={() => onSelectChallenge({ gameSlug: game.gameSlug, gameName: game.gameName, currency: game.currency || 'usdc' })}>{t(`${game.gameName} öffnen`, `Open ${game.gameName}`)}</button>
            )}
          </div>
          <div className="kit-scroll hunt-list">
            <table className="kit-table">
              <thead><tr><th>{t('Platz', 'Rank')}</th><th>{t('Spieler', 'Player')}</th><th>{t('Multiplikator', 'Multiplier')}</th><th>{t('Einsatz', 'Stake')}</th><th>{t('Gewinn', 'Win')}</th>{!game && <th>Slot</th>}<th>{t('Bet-ID', 'Bet ID')}</th></tr></thead>
              <tbody>
                {(allRows ? sorted : sorted.slice(0, ROWS)).map((bet, index) => (
                  <tr key={`${bet.iid}-${index}`}>
                    <td>{index + 1}</td>
                    <td>{bet.anonymous ? <span title={t('Versteckter Einsatz, der Besitzer ist nicht prüfbar.', 'Hidden bet, the owner cannot be checked.')}>{t('Anonym', 'Hidden')}</span> : bet.userName}</td>
                    <td>{formatTimes(multi(bet))}</td>
                    <td>{amount(bet.amount, bet)}</td>
                    <td>{amount(bet.payout, bet)}</td>
                    {!game && <td>{bet.gameName}</td>}
                    <td><button type="button" className="kit-link" title={bet.iid} onClick={() => copy(bet.iid)}>{t('Kopieren', 'Copy')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!allRows && sorted.length > ROWS && <button type="button" className="kit-link" onClick={() => setAllRows(true)}>{t(`Alle ${formatCount(sorted.length)} zeigen`, `Show all ${formatCount(sorted.length)}`)}</button>}
        </>
      )}

      {problems.length > 0 && (
        <div className="kit-alert is-soft">
          <div className="kit-head">
            <h3>{t(`${problems.length} Stellen konnten nicht gelesen werden`, `${problems.length} items could not be read`)}</h3>
            {failedPages.length > 0 && <button type="button" className="pult-btn is-quiet" disabled={busy} onClick={() => void retry(retryForumPages(thread.url, failedPages, accessToken, { onProgress }), (p) => !p.page)}>{t('Seiten erneut laden', 'Reload pages')}</button>}
            {failedBets.length > 0 && <button type="button" className="pult-btn is-quiet" disabled={busy} onClick={() => void retry(loadForumBets(failedBets, accessToken, onProgress), (p) => p.type !== 'bet')}>{t('Einsätze erneut laden', 'Reload bets')}</button>}
            <button type="button" className="pult-btn is-quiet" onClick={() => copy(problems.map((p) => `${p.where}: ${p.message}`).join('\n'))}>{t('Kopieren', 'Copy')}</button>
          </div>
          <pre className="kit-log kit-scroll">{problems.map((p) => `${p.where}: ${p.message}`).join('\n')}</pre>
        </div>
      )}

      {onSelectChallenge && (
        <details className="pult-settings">
          <summary className="kit-link">{t('Slot selbst wählen', 'Choose a slot yourself')}</summary>
          <ManualEntry webSlots={webSlots} onOpen={onSelectChallenge} />
        </details>
      )}
    </section>
  )
}

/** Slot, Währung und Mindesteinsatz aus einem Beitrag von Hand übernehmen. */
function ManualEntry({ webSlots, onOpen }) {
  const t = useT()
  const site = useStakeSiteStore((s) => s.preferredSite)
  const balances = useUserStore((s) => s.balances)
  const options = useMemo(() => buildSelectableCurrencyOptions({ site, ownedCodes: Object.keys(balances || {}) }), [site, balances])
  const [slug, setSlug] = useState('')
  const [picked, setPicked] = useState('')
  const [stake, setStake] = useState(0)
  const currency = picked && options.some((o) => o.value === picked) ? picked : options.find((o) => o.value === 'usdc')?.value || options[0]?.value || 'usdc'
  const slots = useMemo(() => [...webSlots].sort((a, b) => String(a.name).localeCompare(String(b.name))), [webSlots])
  const slot = slots.find((s) => s.slug === slug)
  return (
    <div className="kit-side">
      <label className="pult-set-field">
        <span>Slot</span>
        <select value={slug} onChange={(e) => setSlug(e.target.value)}>
          <option value="">{t('Bitte wählen', 'Please choose')}</option>
          {slots.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
        </select>
      </label>
      <CurrencyPick of={[currency, setPicked]} groups={[{ label: t('Währungen', 'Currencies'), options }]} label={t('Währung', 'Currency')} />
      <Row label={t('Mindesteinsatz', 'Minimum stake')} unit="$"><Num of={[stake, setStake]} decimals placeholder={t('keiner', 'none')} label={t('Mindesteinsatz in Dollar', 'Minimum stake in dollars')} /></Row>
      <button type="button" className="pult-btn is-primary" disabled={!slot} onClick={() => onOpen({ gameSlug: slug, gameName: slot.name, currency, minBetUsd: stake > 0 ? stake : undefined })}>{t('Im Slot öffnen', 'Open in slot')}</button>
    </div>
  )
}
