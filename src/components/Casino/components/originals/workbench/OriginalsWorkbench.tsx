import { useCallback, useState } from 'react'
import { useWorkspaceSessionStatus } from '../../../../../hooks/useWorkspaceSessionStatus'
import { useLiveWalletBalance } from '../../../../../hooks/useLiveWalletBalance'
import { useRunControl } from '../../../../../engine/runControls'
import { useT } from '../../../../../i18n/useT'
import { useUserStore } from '../../../../../store/userStore'
import { useStakeSiteStore } from '../../../../../store/stakeSiteStore'
import { Chart, Row } from '../../../../Pult/kit'
import AutoWagerGcPanel from '../autoWagerGc/AutoWagerGcPanel'
import DiceRunnerTab from '../DiceRunnerTab'
import { useOriginalsSession } from '../hooks/useOriginalsSession'
import OriginalsScriptView from '../OriginalsScriptView'
import { loadProfiles } from '../profileStorage'
import { getOriginalsGame, type OriginalsGameEntry } from '../registry/originalsRegistry'
import { DEFAULT_WORKBENCH_OPTIONS, type OriginalsBettingMode, type OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import BetTable from './BetTable'
import LastResult from './LastResult'
import OriginalsSettings from './OriginalsSettings'
import SessionFacts from './SessionFacts'
import WorkbenchCurrencySelect from './WorkbenchCurrencySelect'
import { loadBettingMode, loadLastOptions, loadWorkbenchSettings, saveBettingMode, saveLastOptions, saveWorkbenchSettings, type WorkbenchSettings } from './workbenchStorage'

interface OriginalsWorkbenchProps {
  gameSlug: string
  onBack: () => void
  accessToken?: string
}

export default function OriginalsWorkbench({ gameSlug, onBack, accessToken }: OriginalsWorkbenchProps) {
  const t = useT()
  const game = getOriginalsGame(gameSlug)
  if (!game) {
    return (
      <div className="kit kit-main">
        <p className="kit-alert">{t(`Unbekanntes Spiel: ${gameSlug}`, `Unknown game: ${gameSlug}`)}</p>
        <div className="kit-bar"><button type="button" className="pult-btn" onClick={onBack}>{t('Alle Spiele', 'All games')}</button></div>
      </div>
    )
  }
  return <GamePage game={game} onBack={onBack} accessToken={accessToken} />
}

/** Strategie mit „Beim Öffnen laden“, sonst die zuletzt eingestellten Werte. */
function initialOptions(slug: string): OriginalsWorkbenchOptions {
  const saved = loadProfiles(slug).find((profile) => profile.loadOnStart)?.options ?? loadLastOptions(slug)
  return { ...DEFAULT_WORKBENCH_OPTIONS, ...saved, game: slug }
}

function GamePage({ game, onBack, accessToken }: { game: OriginalsGameEntry; onBack: () => void; accessToken?: string }) {
  const t = useT()
  const isDice = game.slug === 'dice'
  const onEuSite = useStakeSiteStore((state) => state.preferredSite) === 'eu'
  const [mode, setMode] = useState<OriginalsBettingMode>(() => {
    const saved = loadBettingMode()
    return saved === 'dice-runner' && !isDice ? 'automatic' : saved
  })
  const [settings, setSettings] = useState<WorkbenchSettings>(loadWorkbenchSettings)
  const [options, setOptions] = useState(() => initialOptions(game.slug))
  const session = useOriginalsSession(accessToken, settings)
  const { running, paused, stats, startCooldownSecs: cooldown } = session

  useWorkspaceSessionStatus('originals-automatic', {
    source: 'originals', label: game.name,
    state: paused ? 'paused' : running ? 'running' : null,
    currency: settings.currency,
    destination: { view: 'casino', casinoMode: 'originals' },
  })
  // Beim Verlassen beendet die Sitzung den Lauf selbst.
  useRunControl('originals-automatic', session.stop, stats?.profit, () => {}, stats?.totalWagered ?? null)

  const changeSettings = useCallback((partial: Partial<WorkbenchSettings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...partial }
      saveWorkbenchSettings(next)
      return next
    })
  }, [])
  const changeCurrency = useCallback((currency: string) => {
    useUserStore.getState().setSelectedCurrency(currency)
    changeSettings({ currency })
  }, [changeSettings])
  const changeOptions = (next: OriginalsWorkbenchOptions) => {
    const own = { ...next, game: game.slug }
    setOptions(own)
    saveLastOptions(game.slug, own)
  }
  const changeMode = (next: OriginalsBettingMode) => {
    setMode(next)
    saveBettingMode(next)
  }

  const modes: Array<[OriginalsBettingMode, string]> = [['automatic', t('Automatik', 'Automatic')], ['code', 'Code']]
  if (isDice) modes.push(['dice-runner', 'Dice Runner'])

  return (
    <div className="kit kit-main">
      <div className="kit-title">
        <button type="button" className="pult-btn is-quiet" onClick={onBack} disabled={running} title={running ? t('Stopp zuerst den Lauf', 'Stop the run first') : undefined}>{t('Alle Spiele', 'All games')}</button>
        <img src={game.thumbnailUrl} alt="" />
        <h2>{game.name}</h2>
        <div className="kit-segment" role="group" aria-label={t('Spielart', 'Mode')}>
          {modes.map(([id, label]) => <button key={id} type="button" disabled={running && id !== mode} aria-pressed={mode === id} onClick={() => changeMode(id)}>{label}</button>)}
        </div>
      </div>

      {mode === 'code' && <OriginalsScriptView />}
      {mode === 'dice-runner' && (
        <>
          <p className="kit-alert is-soft">{t('Der Dice Runner ist der ältere Weg. Dasselbe geht in der Automatik: Ziel „Kombi“ und dort die Vorlage zum Jagen.', 'The Dice Runner is the older way. Automatic does the same: target “Combo” and the hunt preset in there.')}</p>
          <DiceRunnerTab />
        </>
      )}
      {mode === 'automatic' && (
        <div className="kit-split">
          <div className="kit-main">
            <section className="kit-panel">
              <div className="kit-head">
                <h2>{t('Lauf', 'Run')}{running && <small>{paused ? t('pausiert', 'paused') : t('läuft', 'running')}</small>}</h2>
                {stats && <button type="button" className="pult-btn is-quiet" disabled={running} onClick={session.resetStats}>{t('Leeren', 'Clear')}</button>}
              </div>
              <LastResult row={session.betList[0]} />
              {stats ? <SessionFacts stats={stats} /> : <p className="kit-note">{running ? t('Der erste Einsatz ist unterwegs.', 'The first bet is on its way.') : t('Stell rechts alles ein und drück Starten.', 'Set everything up on the right and press Start.')}</p>}
              <Chart values={session.chart} label={t('Ergebnis im Verlauf', 'Result over time')} />
            </section>
            <BetTable bets={session.betList} />
          </div>

          <aside className="kit-panel kit-side pult-settings">
            <div className="kit-go">
              {running ? (
                <>
                  <button type="button" className="pult-btn is-hot" onClick={session.stop}>{t('Stoppen', 'Stop')}</button>
                  <button type="button" className="pult-btn" onClick={paused ? session.resume : session.pause}>{paused ? t('Weiter', 'Resume') : t('Pause', 'Pause')}</button>
                </>
              ) : (
                <button type="button" className="pult-btn is-primary" disabled={cooldown > 0} onClick={() => void session.start({ ...options, requestInterval: settings.requestInterval }, settings.currency)}>
                  {cooldown > 0 ? t(`${cooldown} s warten`, `Wait ${cooldown}s`) : t('Starten', 'Start')}
                </button>
              )}
            </div>
            {running && <button type="button" className="pult-btn" onClick={session.armStopOnNextWin}>{t('Nach dem nächsten Gewinn stoppen', 'Stop after the next win')}</button>}
            <section>
              <div className="kit-wide"><WorkbenchCurrencySelect value={settings.currency} onChange={changeCurrency} disabled={running} /></div>
              <Balance currency={settings.currency} accessToken={accessToken} />
            </section>
            <OriginalsSettings gameSlug={game.slug} options={options} onChange={changeOptions} currency={settings.currency} settings={settings} onSettings={changeSettings} disabled={running} />
            {session.logLines.length > 0 && (
              <details open>
                <summary>{t('Protokoll', 'Log')}</summary>
                <pre className="kit-log kit-scroll">{session.logLines.join('\n')}</pre>
              </details>
            )}
          </aside>
        </div>
      )}

      {isDice && onEuSite && <AutoWagerGcPanel />}
    </div>
  )
}

/** Eigene Komponente, damit eine Änderung am Guthaben nicht die ganze Seite neu zeichnet. */
function Balance({ currency, accessToken }: { currency: string; accessToken?: string }) {
  const t = useT()
  const { formattedNative, formattedUsd } = useLiveWalletBalance(currency, { accessToken, syncOnly: true })
  return <Row label={t('Guthaben', 'Balance')}><span>{formattedNative}</span>{formattedUsd && formattedUsd !== formattedNative && <small>{formattedUsd}</small>}</Row>
}
