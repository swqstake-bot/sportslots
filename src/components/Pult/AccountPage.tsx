import { useMemo } from 'react'
import { useSportsFxRates } from '../../hooks/useSportsFxRates'
import { useResultDays, type ResultArea } from '../../hooks/useResultDays'
import { useStakeAccountMeta } from '../../hooks/useStakeAccountMeta'
import { useWorkspaceSessions } from '../../hooks/useWorkspaceSessions'
import { useT, type Translate } from '../../i18n/useT'
import { useStakeSiteStore } from '../../store/stakeSiteStore'
import { useUserStore } from '../../store/userStore'
import type { WorkspaceSessionState } from '../../store/workspaceSessionStore'
import { convertToUsd } from '../../utils/monetaryContract'
import type { WorkspaceDestination } from '../AppShell/workspaceNavigation'
import { getCurrencyLabel } from '../Casino/utils/currencyMeta'
import { dayKey } from '../../engine/today'
import { Fact } from './kit'
import { formatAmount, formatCount, formatPercent, formatNet, formatUsd, netTone } from './pultFormat'

const stateText = (t: Translate, state: WorkspaceSessionState) => ({
  running: t('Läuft', 'Running'), waiting: t('Wartet', 'Waiting'), paused: t('Pausiert', 'Paused'), stopped: t('Gestoppt', 'Stopped'), error: t('Fehler', 'Error'),
})[state]

const areaText = (t: Translate, area: ResultArea) => ({
  slots: 'Slots', originals: 'Originals', 'bonus-hunt': 'Bonus Hunt', hunter: t('Jagd', 'Hunt'), telegram: 'Telegram', balance: t('Guthaben-Regeln', 'Balance rules'), sport: 'Sport',
})[area]

const dayText = (t: Translate, day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(t('de-DE', 'en-GB'), { weekday: 'short', day: 'numeric', month: 'short' })

/** Was die Bots heute und an den letzten Tagen gebracht haben. */
function Results() {
  const t = useT()
  const days = useResultDays()
  const today = days.find((entry) => entry.day === dayKey())
  const earlier = days.filter((entry) => entry.day !== dayKey()).slice(0, 14)
  return (
    <section className="kit-panel">
      <div className="kit-head"><h2>{t('Ergebnis der Bots heute', 'Bot results today')}</h2></div>
      {!today ? <p className="kit-empty">{t('Heute hat noch kein Bot gespielt.', 'No bot has played today.')}</p> : (
        <dl className="kit-facts">
          <Fact label={t('Ergebnis', 'Result')} tone={netTone(today.net)}>{formatNet(today.net)}</Fact>
          <Fact label={t('Umsatz', 'Wagered')}>{formatUsd(today.wagered)}</Fact>
          {today.areas.map(([area, result]) => <Fact key={area} label={areaText(t, area)} tone={netTone(result.net)}>{formatNet(result.net)}</Fact>)}
        </dl>
      )}
      {earlier.length > 0 && (
        <details className="account-days">
          <summary>{t('Letzte Tage', 'Previous days')}</summary>
          <div className="kit-scroll"><table className="kit-table">
            <thead><tr><th>{t('Tag', 'Day')}</th><th className="is-left">{t('Gespielt', 'Played')}</th><th>{t('Umsatz', 'Wagered')}</th><th>{t('Ergebnis', 'Result')}</th></tr></thead>
            <tbody>{earlier.map((entry) => (
              <tr key={entry.day}><td>{dayText(t, entry.day)}</td><td className="is-left">{entry.areas.map(([area]) => areaText(t, area)).join(', ')}</td><td>{formatUsd(entry.wagered)}</td><td className={`is-${netTone(entry.net)}`}>{formatNet(entry.net)}</td></tr>
            ))}</tbody>
          </table></div>
        </details>
      )}
      <p className="kit-note">{t('Zählt ab dieser Version. Sport zählt an dem Tag, an dem der Schein abgerechnet wurde, Wetten von Hand zählen nicht.', 'Counts from this version on. Sports count on the day the slip was settled, bets placed by hand do not count.')}</p>
    </section>
  )
}

/** Alle Guthaben in Dollar, Fortschritt bei Stake und was gerade läuft. */
export function AccountPage({ userName, onNavigate }: { userName?: string; onNavigate: (target: WorkspaceDestination) => void }) {
  const t = useT()
  const site = useStakeSiteStore((state) => state.preferredSite)
  const balances = useUserStore((state) => state.balances)
  const selected = useUserStore((state) => state.selectedCurrency)
  const select = useUserStore((state) => state.setSelectedCurrency)
  const { usdRates } = useSportsFxRates()
  const { meta } = useStakeAccountMeta(Boolean(userName))
  const { sessions } = useWorkspaceSessions()
  const running = sessions.filter((session) => session.state !== 'stopped')

  const rows = useMemo(() => Object.entries(balances)
    .filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => ({ currency, amount, usd: convertToUsd(amount, currency, 'major', usdRates).usdAmount }))
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || a.currency.localeCompare(b.currency)), [balances, usdRates])
  const total = rows.reduce((sum, row) => sum + (row.usd ?? 0), 0)
  const unknown = rows.filter((row) => row.usd == null).length

  if (!userName) {
    return <div className="kit"><section className="kit-panel"><p className="kit-empty">{t('Melde dich unten links bei Stake an, dann stehen hier deine Guthaben.', 'Sign in to Stake at the bottom left to see your balances here.')}</p></section></div>
  }
  const { vip, weeklyWagerUsd } = meta
  return (
    <div className="kit kit-stack">
      <section className="kit-panel">
        <dl className="kit-facts">
          <Fact label={t(`Alle Guthaben von ${userName}`, `All balances of ${userName}`)}>{formatUsd(total)}{unknown > 0 && <small>{t(`${unknown} ohne Kurs`, `${unknown} without a rate`)}</small>}</Fact>
          {weeklyWagerUsd != null && <Fact label={t('Umsatz diese Woche', 'Wagered this week')}>{formatUsd(weeklyWagerUsd)}</Fact>}
          {vip && <Fact label={vip.nextRank === 'Max' ? t('Rang', 'Rank') : t(`${vip.currentRank}, nächster Rang ${vip.nextRank}`, `${vip.currentRank}, next rank ${vip.nextRank}`)}>{vip.nextRank === 'Max' ? vip.currentRank : formatPercent(vip.progress * 100)}{vip.nextRank !== 'Max' && <small>{t(`noch ${formatUsd(vip.remainingWager)} Umsatz`, `${formatUsd(vip.remainingWager)} left to wager`)}</small>}</Fact>}
        </dl>
      </section>
      {site !== 'eu' && <Results />}
      <section className="kit-panel">
        <div className="kit-head"><h2>{t('Läuft gerade', 'Running now')} <small>{formatCount(running.length)}</small></h2></div>
        {running.length === 0 ? <p className="kit-empty">{t('Gerade läuft nichts.', 'Nothing is running.')}</p> : (
          <div className="kit-scroll"><table className="kit-table">
            <thead><tr><th>{t('Bot', 'Bot')}</th><th className="is-left">{t('Was er gerade macht', 'What it is doing')}</th><th>{t('Währung', 'Currency')}</th><th>{t('Zustand', 'State')}</th><th aria-label={t('Öffnen', 'Open')} /></tr></thead>
            <tbody>{running.map((session) => (
              <tr key={session.id}>
                <td>{session.label}</td><td className="is-left">{session.detail || '—'}</td><td>{session.currency?.toUpperCase() || '—'}</td>
                <td className={session.state === 'error' ? 'is-down' : undefined}>{stateText(t, session.state)}</td>
                <td><button type="button" className="pult-btn" onClick={() => onNavigate(session.destination)}>{t('Öffnen', 'Open')}</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      <section className="kit-panel">
        <div className="kit-head"><h2>{t('Guthaben', 'Balances')} <small>Stake.{site}</small></h2></div>
        {rows.length === 0 ? <p className="kit-empty">{t('Auf diesem Konto liegt nichts.', 'This account is empty.')}</p> : (
          <div className="kit-scroll"><table className="kit-table">
            <thead><tr><th>{t('Währung', 'Currency')}</th><th>{t('Bestand', 'Amount')}</th><th>{t('In Dollar', 'In dollars')}</th><th>{t('Anzeige unten links', 'Shown bottom left')}</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.currency}>
                <td>{getCurrencyLabel(row.currency)}</td><td>{formatAmount(row.amount)}</td><td>{row.usd == null ? t('kein Kurs', 'no rate') : formatUsd(row.usd)}</td>
                <td>{row.currency === selected ? t('ausgewählt', 'selected') : <button type="button" className="pult-btn" onClick={() => select(row.currency)}>{t('Auswählen', 'Select')}</button>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  )
}
