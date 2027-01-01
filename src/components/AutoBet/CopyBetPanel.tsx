import { useT, type Translate } from '../../i18n/useT'
import { useAutoBetStore } from '../../store/autoBetStore'
import { useCopyBetStore, type CopyBetSettings, type CopyFeedRow } from '../../store/copyBetStore'
import { Check, Fact, Field, Num, Pick, Row, type Setting } from '../Pult/kit'
import { formatCount, formatTimes, formatUsd } from '../Pult/pultFormat'
import { ActivityList } from './ActivityPanel'
import { confirmAlongside, WalletPick } from './AutoBetPage'
import type { Sport } from './AutoBetView'
import { ProfilesPanel } from './ProfilesPanel'

/** Wetten anderer Spieler aus der Live-Liste von Stake nachspielen. */
export function CopyBetPanel({ sports, onSport }: { sports: Sport[]; onSport: (slug: string) => void }) {
  const t = useT()
  const settings = useCopyBetStore((s) => s.settings)
  const update = useCopyBetStore((s) => s.updateSettings)
  const field = <K extends keyof CopyBetSettings>(name: K): Setting<CopyBetSettings[K]> => [settings[name], (value) => update({ [name]: value })]
  const text = (name: 'eventFilter' | 'userInclude' | 'userExclude', label: string, placeholder: string) => (
    <Field label={label} title={t('Mehrere mit Komma trennen', 'Separate several with commas')}>
      <input type="text" value={settings[name]} placeholder={placeholder} onChange={(event) => update({ [name]: event.target.value })} />
    </Field>
  )

  return (
    <div className="kit kit-split">
      <div className="kit-main">
        <section className="kit-panel">
          <div className="kit-head"><h2>{t('Welche Wetten', 'Which bets')}</h2></div>
          <div className="kit-form">
            <Pick of={field('feed')} label={t('Liste bei Stake', 'List on Stake')} options={[['highroller', t('Hohe Einsätze', 'High rollers')], ['all', t('Alle Wetten', 'All bets')], ['both', t('Beide', 'Both')]]} />
            <Pick of={[settings.sportSlug, onSport]} label={t('Sportart', 'Sport')} options={[['all', t('Alle', 'All')], ...sports.map((sport) => [sport.slug, sport.name] as const)]} />
            <Field label={t('Quote ab', 'Odds from')}><Num of={field('minOdds')} min={1} decimals label={t('Quote ab', 'Odds from')} /></Field>
            <Field label={t('Quote bis', 'Odds up to')}><Num of={field('maxOdds')} min={1} decimals label={t('Quote bis', 'Odds up to')} /></Field>
            <Field label={t('Ihr Einsatz ab, in $', 'Their stake from, in $')}><Num of={field('minStakeUsd')} decimals label={t('Ihr Einsatz ab, in Dollar', 'Their stake from, in dollars')} /></Field>
            <Field label={t('Ihr Einsatz bis, in $', 'Their stake up to, in $')}><Num of={field('maxStakeUsd')} decimals placeholder={t('offen', 'no cap')} label={t('Ihr Einsatz bis, in Dollar', 'Their stake up to, in dollars')} /></Field>
            <Field label={t('Tipps ab', 'Legs from')}><Num of={field('minLegs')} min={1} label={t('Tipps ab', 'Legs from')} /></Field>
            <Field label={t('Tipps bis', 'Legs up to')}><Num of={field('maxLegs')} min={1} label={t('Tipps bis', 'Legs up to')} /></Field>
            {text('eventFilter', t('Nur Spiele mit', 'Only events with'), t('alle Spiele', 'all events'))}
            {text('userInclude', t('Nur diese Spieler', 'Only these players'), t('alle Spieler', 'all players'))}
            {text('userExclude', t('Nicht diese Spieler', 'Not these players'), t('niemand', 'nobody'))}
          </div>
          {settings.minOdds > settings.maxOdds && <p className="kit-alert">{t('„Quote ab“ ist größer als „Quote bis“. So passt keine Wette.', '“Odds from” is higher than “Odds up to”. No bet can match.')}</p>}
          <div className="kit-ticks">
            <Check of={field('skipHiddenUsers')} label={t('Versteckte Spieler auslassen', 'Skip hidden players')} />
            <Check of={field('skipCustomBet')} label={t('Kombis aus einem Spiel auslassen', 'Skip same-game multis')} />
            <Check of={field('skipOwnBets')} label={t('Eigene Wetten auslassen', 'Skip own bets')} />
            <Check of={field('ignoreExistingOnStart')} label={t('Nur Wetten nach dem Start', 'Only bets after the start')} />
          </div>
        </section>
        <Feed scanOnly={settings.scanOnly} />
      </div>

      <aside className="kit-panel kit-side pult-settings">
        <StartStop scanOnly={settings.scanOnly} />
        <section>
          <h3>{t('Einsatz', 'Stake')}</h3>
          <WalletPick of={field('currency')} />
          <Pick of={field('stakeMode')} label={t('Höhe', 'Amount')} options={[['fixed', t('Fester Betrag', 'Fixed amount')], ['percent', t('Anteil ihres Einsatzes', 'Share of their stake')], ['cap', t('Gleicher Einsatz bis zur Obergrenze', 'Same stake up to the cap')]]} />
          {settings.stakeMode === 'fixed' && <Row label={t('Je Wette', 'Per bet')} unit="$"><Num of={field('copyStakeUsd')} min={0.01} decimals label={t('Einsatz je Wette in Dollar', 'Stake per bet in dollars')} /></Row>}
          {settings.stakeMode === 'percent' && <Row label={t('Anteil', 'Share')} unit="%"><Num of={field('copyPercent')} decimals label={t('Anteil ihres Einsatzes in Prozent', 'Share of their stake in percent')} /></Row>}
          {settings.stakeMode !== 'fixed' && <Row label={t('Höchstens', 'At most')} unit="$"><Num of={field('copyMaxUsd')} min={0.01} decimals label={t('Höchstens je Wette in Dollar', 'At most per bet in dollars')} /></Row>}
          <Check of={[settings.oddsChange !== 'none', (on) => update({ oddsChange: on ? 'any' : 'none' })]} label={t('Geänderte Quoten annehmen', 'Accept changed odds')} />
        </section>
        <section>
          <h3>{t('Ablauf', 'Process')}</h3>
          <Row label={t('Einsatz je Sitzung', 'Stake per session')} unit="$"><Num late of={field('maxInvestUsd')} decimals placeholder={t('offen', 'no cap')} label={t('Höchster Einsatz je Sitzung in Dollar', 'Highest stake per session in dollars')} /></Row>
          <Row label={t('Nachsehen alle', 'Check every')} unit="s"><Num of={[settings.pollMs / 1000, (seconds) => update({ pollMs: Math.round(seconds * 1000) })]} min={1.2} decimals label={t('Nachsehen alle so viele Sekunden', 'Check every so many seconds')} /></Row>
          <Check of={field('scanOnly')} label={t('Nur zusehen, nichts setzen', 'Watch only, place nothing')} />
        </section>
        <ProfilesPanel mode="copybet" />
      </aside>
    </div>
  )
}

function StartStop({ scanOnly }: { scanOnly: boolean }) {
  const t = useT()
  const { isRunning, start, stop } = useCopyBetStore()
  const autoRunning = useAutoBetStore((s) => s.isRunning)
  const onStart = () => {
    if (scanOnly || confirmAlongside(t('AutoBet läuft schon und setzt vom selben Guthaben. Kopieren trotzdem starten?', 'AutoBet is already running and bets from the same balance. Start Copy anyway?'), autoRunning)) start()
  }
  return (
    <div className="kit-go">
      <button type="button" className="pult-btn is-primary" disabled={isRunning} onClick={onStart}>{isRunning ? t('Kopieren läuft', 'Copy running') : scanOnly ? t('Zusehen starten', 'Start watching') : t('Kopieren starten', 'Start copying')}</button>
      <button type="button" className={`pult-btn${isRunning ? ' is-hot' : ''}`} disabled={!isRunning} onClick={stop}>{t('Stoppen', 'Stop')}</button>
    </div>
  )
}

function rowState(t: Translate, row: CopyFeedRow): string {
  if (row.copied) return t('kopiert', 'copied')
  return row.skipReason || (row.matched ? t('passt', 'matches') : '—')
}

function Feed({ scanOnly }: { scanOnly: boolean }) {
  const t = useT()
  const { lastFeed, copiedCount, scannedCount, investedUsd, settings, logs, isRunning, clearLogs } = useCopyBetStore()
  return (
    <>
      {(isRunning || scannedCount > 0 || copiedCount > 0) && (
        <section className="kit-panel">
          <dl className="kit-facts">
            <Fact label={t('Kopiert', 'Copied')}>{formatCount(copiedCount)}</Fact>
            <Fact label={t('Einsatz', 'Staked')}>{formatUsd(investedUsd)}{settings.maxInvestUsd > 0 && <small>{t(`von ${formatUsd(settings.maxInvestUsd)}`, `of ${formatUsd(settings.maxInvestUsd)}`)}</small>}</Fact>
            <Fact label={t('Neue Wetten gesehen', 'New bets seen')}>{formatCount(scannedCount)}</Fact>
          </dl>
        </section>
      )}
      <section className="kit-panel">
        <div className="kit-head"><h2>{t('Aktuelle Liste', 'Current list')}</h2></div>
        {lastFeed.length === 0 ? (
          <p className="kit-empty">{isRunning ? t('Wird geladen…', 'Loading…') : scanOnly ? t('Nach dem Start siehst du hier, welche Wetten passen.', 'After the start you see here which bets match.') : t('Nach dem Start siehst du hier die Wetten anderer Spieler und ob sie kopiert wurden.', 'After the start you see the bets of other players here and whether they were copied.')}</p>
        ) : (
          <div className="kit-scroll copy-list">
            <table className="kit-table">
              <thead><tr><th>{t('Spiel', 'Event')}</th><th className="is-left">{t('Spieler', 'Player')}</th><th>{t('Quote', 'Odds')}</th><th>{t('Einsatz', 'Stake')}</th><th>{t('Tipps', 'Legs')}</th><th className="is-left">{t('Ergebnis', 'Outcome')}</th></tr></thead>
              <tbody>
                {lastFeed.map((row, index) => (
                  <tr key={`${row.iid || row.id}-${index}`} className={row.copied ? 'is-live' : undefined}>
                    <td>{row.event}</td>
                    <td className="is-left">{row.hidden ? t('Versteckt', 'Hidden') : row.user}</td>
                    <td>{formatTimes(row.odds)}</td>
                    <td>{row.stakeUsd > 0 ? formatUsd(row.stakeUsd) : '—'}</td>
                    <td>{row.legs}</td>
                    <td className="is-left">{rowState(t, row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {logs.length > 0 && (
        <section className="kit-panel">
          <div className="kit-head"><h2>{t('Protokoll', 'Log')}</h2><button type="button" className="pult-btn" onClick={clearLogs}>{t('Leeren', 'Clear')}</button></div>
          <ActivityList lines={logs} empty="" />
        </section>
      )}
    </>
  )
}
