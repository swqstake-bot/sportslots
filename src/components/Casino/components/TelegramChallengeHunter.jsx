/** Jagd auf Slots aus Telegram-Nachrichten: eigene Warteschlange und eigene Läufe, unabhängig von der Jagd auf Stake. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRunControl } from '../../../engine/runControls'
import { getT, useT } from '../../../i18n/useT'
import { useStakeSiteStore } from '../../../store/stakeSiteStore'
import { Fact } from '../../Pult/kit'
import { formatClock, formatNet, formatTarget, formatUsd, netTone } from '../../Pult/pultFormat'
import { fetchCurrencyRates } from '../api/stakeChallenges'
import { isEuGoldCoinCode } from '../constants/currencies'
import { assessChallengeDifficulty, rankChallengesByCruncherEase } from '../utils/challengeDifficulty'
import { setTelegramSlotTargets } from '../utils/hunterSlotTargetsBridge'
import { requestNotificationPermission } from '../utils/notifications'
import { parsePacksChallengeHints } from '../utils/packsOriginalsChallenge'
import { parseTelegramStakeMessage } from '../utils/parseTelegramStakeMessage'
import { readStorageJson, writeStorageJson } from '../utils/storageRegistry'
import { runTelegramChallengeSession } from '../utils/telegramHunterRun'
import { HunterQueue } from './hunter/HunterQueue'
import { HunterRuns } from './hunter/HunterRuns'
import { TelegramAccount } from './hunter/TelegramAccount'
import { TelegramSettings } from './hunter/TelegramSettings'

const SETTINGS_KEY = 'slotbot_telegram_settings_v1'
const BEST_MULTI_KEY = 'slotbot_hunter_best_multi_by_slug'
const HITS_KEY = 'slotbot_hunter_challenge_hits'
const DIRECT_ORIGINALS = new Set(['packs', 'dice', 'limbo', 'mines', 'plinko', 'keno'])
const MAX_LOG = 150

const DEFAULTS = {
  sourceCurrency: 'xrp',
  targetCurrency: 'usd',
  autoOptimalTargetCurrency: true,
  maxParallel: 4,
  stopLoss: 0,
  stopProfit: 0,
  /** Einsatz, wenn die Nachricht keinen Mindesteinsatz nennt. */
  fallbackStake: 0.1,
  /** Was mehr verlangt, wird nicht gespielt: der Betrag kommt aus einer fremden Nachricht. */
  maxStake: 5,
  casesIdentifier: '',
  casesChain: false,
  casesDifficulty: 'medium',
}

function loadSettings() {
  // Einzelne Werte lagen früher unter eigenen Schlüsseln.
  const old = {}
  try {
    const stake = Number(localStorage.getItem('slotbot_tg_fallback_min_bet_usd_v1'))
    if (stake > 0) old.fallbackStake = stake
    old.casesIdentifier = localStorage.getItem('slotbot_tg_cases_bet_identifier_v1') || ''
    old.casesChain = localStorage.getItem('slotbot_tg_cases_bet_chain_identifier_v1') === '1'
  } catch {
    /* kein Speicher */
  }
  return { ...DEFAULTS, ...old, ...readStorageJson(SETTINGS_KEY, {}) }
}

function recordHit(entry) {
  const list = readStorageJson(HITS_KEY, [])
  if (Array.isArray(list)) writeStorageJson(HITS_KEY, [{ ...entry, at: Date.now() }, ...list].slice(0, 500))
}

/** Kleinstes genanntes Ziel ab 2×, sonst 0 (ohne festes Ziel, z. B. „erste legendäre Karte“). */
function targetFrom(parsed) {
  const all = parsed.targetMultipliers || []
  const usable = all.filter((value) => value >= 2)
  const list = usable.length ? usable : all
  return list.length ? Math.min(...list) : 0
}

const isOriginal = (slug, parsed) => Boolean(parsed?.isOriginalsChallenge) || DIRECT_ORIGINALS.has(String(slug || '').toLowerCase())

function toChallenge(parsed, game, messageKey, fallbackStake) {
  const target = targetFrom(parsed)
  const required = Number(parsed.minBetUsd)
  return {
    id: `tg_${messageKey}_${game.slug}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
    gameSlug: game.slug,
    game: { slug: game.slug, name: game.name },
    gameName: game.name,
    minBetUsd: required > 0 ? required : fallbackStake,
    targetMultiplier: target,
    originalsOpenEnded: target === 0,
    isOriginalsChallenge: isOriginal(game.slug, parsed),
    originalsObjective: parsed.originalsObjectiveHint || null,
    packsHints: game.slug === 'packs' ? parsePacksChallengeHints(parsed.originalsObjectiveHint || '') : null,
    award: null,
    active: true,
  }
}

export default function TelegramChallengeHunter({ accessToken, webSlots = [], onDiscoveredSlots, onHubStatsChange }) {
  const t = useT()
  const isEu = useStakeSiteStore((s) => s.preferredSite) === 'eu'

  const [settings, setSettings] = useState(loadSettings)
  const changeSettings = useCallback((part) => setSettings((prev) => ({ ...prev, ...part })), [])
  const field = (name) => [settings[name], (value) => changeSettings({ [name]: value })]
  useEffect(() => {
    writeStorageJson(SETTINGS_KEY, settings)
  }, [settings])
  // Auf Stake.eu gibt es nur eine Währung je Guthaben.
  const wallet = isEu === isEuGoldCoinCode(settings.sourceCurrency) ? settings.sourceCurrency : isEu ? 'sweeps' : DEFAULTS.sourceCurrency
  const play = isEu ? wallet : isEuGoldCoinCode(settings.targetCurrency) ? DEFAULTS.targetCurrency : settings.targetCurrency

  const [auto, setAuto] = useState(false)
  const [listening, setListening] = useState(false)
  const [draft, setDraft] = useState('')
  const [challenges, setChallenges] = useState([])
  const [queue, setQueue] = useState([])
  const [runs, setRuns] = useState({})
  const [rates, setRates] = useState({})
  const [total, setTotal] = useState({ wagered: 0, won: 0, lost: 0 })
  const [best, setBest] = useState(() => readStorageJson(BEST_MULTI_KEY, {}))
  const [difficulty, setDifficulty] = useState({})
  const [checking, setChecking] = useState(() => new Set())
  /** Slots, deren Schwierigkeit gerade geprüft wird, bevor sie eingereiht werden. */
  const [rating, setRating] = useState('')
  const [logs, setLogs] = useState([])

  const runners = useRef({})
  const totalRef = useRef(total)
  const settingsRef = useRef(settings)
  const slotsRef = useRef(webSlots)
  const ratesRef = useRef(rates)
  const seen = useRef(new Set())
  useEffect(() => {
    settingsRef.current = settings
    slotsRef.current = webSlots
    ratesRef.current = rates
  })

  const log = useCallback((de, en = de) => setLogs((prev) => [`${formatClock()}  ${getT()(de, en)}`, ...prev].slice(0, MAX_LOG)), [])

  /** Das Ergebnis muss sofort stimmen: die Grenzen werden vor jedem Spin damit geprüft. */
  const addToTotal = useCallback((change) => {
    totalRef.current = change(totalRef.current)
    setTotal(totalRef.current)
  }, [])

  useEffect(() => {
    if (!accessToken) return
    fetchCurrencyRates(accessToken).then(setRates).catch(() => {})
  }, [accessToken])

  const runList = useMemo(() => Object.entries(runs).map(([id, run]) => ({ id, ...run })), [runs])
  const running = runList.filter((run) => run.status === 'running')
  const net = total.won - total.lost

  // Der Slots-Bereich markiert damit Treffer, die auch hier zählen.
  useEffect(() => {
    const targets = {}
    for (const run of Object.values(runs)) {
      if (run.status === 'running' && run.slotSlug && run.targetMultiplier > 0) (targets[run.slotSlug] ??= new Set()).add(run.targetMultiplier)
    }
    setTelegramSlotTargets(Object.fromEntries(Object.entries(targets).map(([slug, set]) => [slug, [...set].sort((a, b) => a - b)])))
  }, [runs])

  useEffect(() => {
    const count = (...states) => Object.values(runs).filter((run) => states.includes(run.status)).length
    onHubStatsChange?.({
      source: 'telegram',
      queued: queue.length,
      running: count('running'),
      armed: auto,
      failed: count('failed'),
      completed: count('target_hit', 'completed'),
      bestMulti: Math.max(0, ...Object.values(best).map(Number).filter(Number.isFinite)),
      ts: Date.now(),
    })
  }, [queue.length, runs, auto, best, onHubStatsChange])

  const withSlotName = (challenge) => {
    const slot = slotsRef.current.find((entry) => entry.slug === challenge.gameSlug)
    return slot ? { ...challenge, gameName: challenge.gameName || slot.name, game: { slug: slot.slug, name: slot.name } } : challenge
  }

  /** Slots einer Nachricht einreihen, die leichtesten zuerst. */
  const queueMessage = useCallback(
    async (parsed, messageKey) => {
      const fresh = parsed.games.filter((game) => !seen.current.has(`${messageKey}::${game.slug}`))
      for (const game of fresh) seen.current.add(`${messageKey}::${game.slug}`)
      const { fallbackStake, maxStake } = settingsRef.current
      const all = fresh.map((game) => toChallenge(parsed, game, messageKey, fallbackStake))
      let list = all.filter((challenge) => challenge.minBetUsd <= maxStake)
      for (const challenge of all) {
        if (!list.includes(challenge)) {
          log(
            `${challenge.gameName} nicht eingereiht: verlangt ${formatUsd(challenge.minBetUsd)}, erlaubt sind höchstens ${formatUsd(maxStake)}.`,
            `${challenge.gameName} not queued: requires ${formatUsd(challenge.minBetUsd)}, allowed is at most ${formatUsd(maxStake)}.`
          )
        }
      }
      if (!list.length) return

      const ratable = list.filter((challenge) => !challenge.isOriginalsChallenge && challenge.targetMultiplier > 1)
      if (ratable.length > 1) {
        setRating(ratable.map((challenge) => challenge.gameName).join(', '))
        try {
          const ranked = await rankChallengesByCruncherEase(ratable.map(withSlotName))
          const order = ranked.map((entry) => list.find((challenge) => challenge.id === entry.challenge.id)).filter(Boolean)
          list = [...order, ...list.filter((challenge) => !order.includes(challenge))]
          setDifficulty((prev) => ({ ...prev, ...Object.fromEntries(ranked.filter((entry) => entry.assessment).map((entry) => [entry.challenge.id, entry.assessment])) }))
        } catch {
          log('Die Schwierigkeit ließ sich nicht prüfen, die Reihenfolge bleibt wie in der Nachricht.', 'The difficulty could not be checked, the order stays as in the message.')
        }
        setRating('')
      }

      setChallenges((prev) => [...prev, ...list.filter((challenge) => !prev.some((known) => known.id === challenge.id))])
      setQueue((prev) => [...prev, ...list.map((challenge) => challenge.id).filter((id) => !prev.includes(id))])
      const names = list.map((challenge) => challenge.gameName).join(', ')
      log(`Eingereiht: ${names}`, `Queued: ${names}`)

      const known = new Set(slotsRef.current.map((slot) => slot.slug))
      const unknown = list.filter((challenge) => !known.has(challenge.gameSlug))
      if (unknown.length) {
        onDiscoveredSlots?.(unknown.map((challenge) => ({ slug: challenge.gameSlug, name: challenge.gameName, providerId: challenge.isOriginalsChallenge ? 'stakeOriginals' : 'stakeEngine' })))
      }
    },
    [log, onDiscoveredSlots]
  )

  const stopRunners = () => {
    for (const runner of Object.values(runners.current)) if (runner) runner.stop = true
  }
  /** Grenze erreicht oder Guthaben leer: auch nichts Neues mehr starten. */
  const stopQueue = useCallback(() => {
    setAuto(false)
    setQueue([])
    seen.current.clear()
  }, [])
  const stopAll = useCallback(() => {
    stopRunners()
    stopQueue()
    log('Alles gestoppt, die Warteschlange ist leer.', 'Everything stopped, the queue is empty.')
  }, [log, stopQueue])
  useRunControl('casino-telegram', stopAll, net, stopRunners, total.wagered)

  const start = useCallback(
    async (id) => {
      const challenge = challenges.find((entry) => entry.id === id)
      if (!challenge) return
      const slot = slotsRef.current.find((entry) => entry.slug === challenge.gameSlug) || {
        slug: challenge.gameSlug,
        name: challenge.gameName,
        providerId: challenge.isOriginalsChallenge ? 'stakeOriginals' : 'stakeEngine',
      }
      const { autoOptimalTargetCurrency, casesIdentifier, casesChain, casesDifficulty } = settingsRef.current
      await runTelegramChallengeSession({
        challenge,
        challengeId: id,
        accessToken,
        slot,
        rates: ratesRef.current,
        sourceCurrency: wallet,
        targetCurrency: play,
        autoOptimalTargetCurrency: autoOptimalTargetCurrency && !isEu,
        getLimits: () => settingsRef.current,
        runnersRef: runners,
        setActiveRuns: setRuns,
        setTotalSessionStats: addToTotal,
        totalStatsRef: totalRef,
        log,
        setBestMultiBySlot: setBest,
        persistBestMultiMap: (map) => writeStorageJson(BEST_MULTI_KEY, map),
        persistChallengeHitRecord: recordHit,
        onInsufficientBalance: stopQueue,
        onSessionStopLimit: stopQueue,
        casesBetIdentifier: casesIdentifier,
        chainCasesBetIdentifier: casesChain,
        casesBetDifficulty: casesDifficulty,
      })
    },
    [challenges, accessToken, wallet, play, isEu, addToTotal, log, stopQueue]
  )

  const startQueued = useCallback(
    (id) => {
      setQueue((prev) => prev.filter((entry) => entry !== id))
      void start(id)
    },
    [start]
  )
  const full = running.length >= settings.maxParallel
  useEffect(() => {
    if (!auto || full || !queue.length) return
    const timer = setTimeout(() => startQueued(queue[0]), 0)
    return () => clearTimeout(timer)
  }, [auto, full, queue, startQueued])

  const stopRun = useCallback((id) => {
    if (runners.current[id]) runners.current[id].stop = true
  }, [])
  const removeRun = useCallback((id) => {
    if (runners.current[id]) runners.current[id].stop = true
    delete runners.current[id]
    setRuns((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id)))
  }, [])

  const reset = () => {
    stopRunners()
    stopQueue()
    runners.current = {}
    setRuns({})
    setChallenges([])
    setDifficulty({})
    addToTotal(() => ({ wagered: 0, won: 0, lost: 0 }))
    setLogs([])
  }

  const checkDifficulty = async (challenge) => {
    setChecking((prev) => new Set(prev).add(challenge.id))
    const assessment = await assessChallengeDifficulty(withSlotName(challenge), { force: true }).catch(() => ({ grade: 'error' }))
    setDifficulty((prev) => ({ ...prev, [challenge.id]: assessment }))
    setChecking((prev) => new Set([...prev].filter((id) => id !== challenge.id)))
  }

  const parsed = useMemo(() => parseTelegramStakeMessage(draft), [draft])
  const queueDraft = async (e) => {
    e.preventDefault()
    void requestNotificationPermission()
    await queueMessage(parsed, `manual_${Date.now()}`)
    setDraft('')
  }
  const onMessage = useCallback((text, id) => void queueMessage(parseTelegramStakeMessage(text), id), [queueMessage])

  const queueRows = queue.flatMap((id) => {
    const challenge = challenges.find((entry) => entry.id === id)
    return challenge ? [{ runId: id, challenge }] : []
  })
  const required = Number(parsed.minBetUsd) > 0 ? Number(parsed.minBetUsd) : 0
  const draftTarget = targetFrom(parsed)

  return (
    <div className="kit kit-split">
      <div className="kit-main">
        {total.wagered > 0 && (
          <section className="kit-panel">
            <dl className="kit-facts">
              <Fact label={t('Ergebnis', 'Result')} tone={netTone(net)}>{formatNet(net)}</Fact>
              <Fact label={t('Umsatz', 'Wagered')}>{formatUsd(total.wagered)}</Fact>
            </dl>
          </section>
        )}
        {runList.length > 0 && (
          <HunterRuns
            runs={runList}
            runningCount={running.length}
            maxParallel={settings.maxParallel}
            rates={rates}
            onStop={stopRun}
            onRestart={start}
            onRemove={removeRun}
            onClearDone={() => setRuns((prev) => Object.fromEntries(Object.entries(prev).filter(([, run]) => run.status === 'running')))}
          />
        )}
        {rating && <p className="kit-note" role="status">{t(`Schwierigkeit wird geprüft, die leichtesten kommen zuerst: ${rating}`, `Checking the difficulty, the easiest come first: ${rating}`)}</p>}
        {queueRows.length > 0 && (
          <HunterQueue
            rows={queueRows}
            full={full}
            onStart={startQueued}
            onRemove={(id) => setQueue((prev) => prev.filter((entry) => entry !== id))}
            onClear={() => setQueue([])}
            difficulty={difficulty}
            difficultyLoading={checking}
            onAnalyze={checkDifficulty}
          />
        )}

        <TelegramAccount listening={listening} onListening={setListening} onMessage={onMessage} />

        <form className="kit-panel" onSubmit={queueDraft}>
          <div className="kit-head"><h2>{t('Nachricht einfügen', 'Paste a message')}</h2></div>
          <textarea className="kit-code is-text" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('Text mit Links zu Slots auf Stake', 'Text with links to slots on Stake')} aria-label={t('Text der Nachricht', 'Message text')} />
          {draft.trim() && (
            <p className={parsed.games.length ? 'kit-note' : 'kit-alert is-soft'}>
              {parsed.games.length === 0
                ? t('Kein Link zu einem Slot gefunden.', 'No link to a slot found.')
                : [
                    parsed.games.map((game) => game.name).join(', '),
                    draftTarget ? t(`Ziel ${formatTarget(draftTarget)}`, `target ${formatTarget(draftTarget)}`) : t('kein festes Ziel, läuft bis zur Grenze oder zum Stopp', 'no fixed target, runs until a limit or stop'),
                    required ? t(`Mindesteinsatz ${formatUsd(required)}`, `minimum stake ${formatUsd(required)}`) : t(`kein Mindesteinsatz genannt, gespielt wird mit ${formatUsd(settings.fallbackStake)}`, `no minimum stake given, plays ${formatUsd(settings.fallbackStake)}`),
                  ].join(t('; ', '; '))}
            </p>
          )}
          <div className="kit-go"><button type="submit" className="pult-btn is-primary" disabled={!parsed.games.length}>{t('Slots einreihen', 'Queue slots')}</button></div>
        </form>

        {logs.length > 0 && (
          <details className="kit-panel kit-fold">
            <summary>{t('Protokoll', 'Log')}</summary>
            <pre className="kit-log kit-scroll">{logs.join('\n')}</pre>
          </details>
        )}
      </div>
      <TelegramSettings
        field={field}
        isEu={isEu}
        wallet={wallet}
        play={play}
        auto={auto}
        canStop={auto || running.length > 0 || queue.length > 0}
        onStart={() => {
          void requestNotificationPermission()
          setAuto(true)
        }}
        onStop={stopAll}
        onReset={reset}
      />
    </div>
  )
}
