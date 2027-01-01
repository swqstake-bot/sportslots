import { useEffect, useRef } from 'react'
import { StakeApi } from '../api/client'
import { getT } from '../i18n/useT'
import { formatTimes, formatUsd } from '../components/Pult/pultFormat'
import { Queries } from '../api/queries'
import { fetchCurrencyRates } from '../components/Casino/api/stakeChallenges'
import { hasMarketRates } from '../components/Casino/utils/currencyRates'
import { placeSportBetWithPolicy } from '../services/sportsRuntime'
import { useCopyBetStore, type CopyFeedRow } from '../store/copyBetStore'
import { useUserStore } from '../store/userStore'
import { recordPlacedBet } from '../store/betJournalStore'
import { useProfilesStore } from '../store/profilesStore'
import {
  currencyToUsd,
  matchCopyFilters,
  parseSportBet,
  resolveCopyStakeUsd,
  usdToCurrency,
  type FeedBoardRow,
} from '../utils/copyBetFilter'

function sleep(ms: number, signal: { cancelled: boolean }) {
  if (ms <= 0) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const start = Date.now()
    const tick = () => {
      if (signal.cancelled || Date.now() - start >= ms) {
        resolve()
        return
      }
      setTimeout(tick, Math.min(40, Math.max(10, ms - (Date.now() - start))))
    }
    tick()
  })
}

const COPY_PLACE_DELAY_MS = 125

function slipKey(ids: string[]): string {
  return [...ids].sort().join('|')
}

async function fetchBoard(feed: 'all' | 'highroller', limit: number): Promise<FeedBoardRow[]> {
  if (feed === 'highroller') {
    const res = await StakeApi.query<any>(Queries.HighrollerSportBets, { limit })
    return Array.isArray(res?.data?.highrollerSportBets) ? res.data.highrollerSportBets : []
  }
  const res = await StakeApi.query<any>(Queries.AllSportBets, { limit })
  return Array.isArray(res?.data?.allSportBets) ? res.data.allSportBets : []
}

export function useCopyBetEngine() {
  const isRunning = useCopyBetStore((s) => s.isRunning)
  const runningRef = useRef(false)

  useEffect(() => {
    if (!isRunning) {
      runningRef.current = false
      return
    }
    runningRef.current = true
    const signal = { cancelled: false }

    void (async () => {
      const t = getT()
      const store = useCopyBetStore.getState()
      store.resetCounters()
      store.addLog(t('Kopieren gestartet', 'Copy started'), 'info')
      const copied = new Set<string>()
      const seen = new Set<string>()
      const before = new Set<string>()
      const placedSlips = new Set<string>()
      // Je Liste: erst wenn eine Liste wirklich da war, gilt alles Spätere als neu. Sonst würde nach einer
      // leeren ersten Antwort der ganze Bestand kopiert.
      const primed = new Set<string>()
      let primedLogged = false
      let rates: Record<string, number> = {}
      let lastRateAt = 0
      let rateWarned = false
      const refreshRates = async () => {
        try {
          const fresh = await fetchCurrencyRates('')
          // Ohne Verbindung kommen nur die festen 1:1-Kurse: alte Kurse behalten und bald erneut fragen.
          if (hasMarketRates(fresh)) {
            rates = fresh
            lastRateAt = Date.now()
            return
          }
          if (!Object.keys(rates).length) rates = fresh ?? {}
        } catch {
          /* nächster Durchlauf versucht es erneut */
        }
        if (!rateWarned) {
          rateWarned = true
          store.addLog(t('Noch keine Kurse. Wetten in anderen Währungen werden solange ausgelassen.', 'No rates yet. Bets in other currencies are skipped until then.'), 'warning')
        }
      }
      await refreshRates()

      // signal gehört zu diesem Lauf: nach Stop und sofortigem Start liefe sonst der alte Lauf weiter mit.
      const active = () => !signal.cancelled && runningRef.current && useCopyBetStore.getState().isRunning
      while (active()) {
        const { settings } = useCopyBetStore.getState()
        if (Date.now() - lastRateAt > 10 * 60 * 1000) await refreshRates()
        const ownName = useUserStore.getState().user?.name || ''
        const feeds: Array<'all' | 'highroller'> =
          settings.feed === 'both' ? ['highroller', 'all'] : [settings.feed]
        const preview: CopyFeedRow[] = []
        const previewSeen = new Set<string>()
        let newCount = 0
        try {
          for (const feed of feeds) {
            const rows = await fetchBoard(feed, 40)
            const isPrimed = primed.has(feed) || !settings.ignoreExistingOnStart
            for (const row of rows) {
              if (!active()) break
              const parsed = parseSportBet(row)
              if (!parsed) continue
              const stakeUsd = currencyToUsd(parsed.amount, parsed.currency, rates)
              const skip =
                stakeUsd == null
                  ? t(`kein Kurs für ${parsed.currency.toUpperCase()}`, `no rate for ${parsed.currency.toUpperCase()}`)
                  : matchCopyFilters(parsed, settings, stakeUsd, ownName)
              const previewId = parsed.iid || parsed.id
              if (previewId && previewSeen.has(previewId)) continue
              if (previewId) previewSeen.add(previewId)
              preview.push({
                id: parsed.id,
                iid: parsed.iid,
                user: parsed.hidden ? 'Hidden' : parsed.user || '—',
                hidden: parsed.hidden,
                odds: parsed.odds,
                stakeUsd: stakeUsd ?? 0,
                currency: parsed.currency,
                amount: parsed.amount,
                legs: parsed.legs,
                sport: parsed.sport,
                event: parsed.event,
                matched: !skip,
                skipReason: skip || (!isPrimed || before.has(previewId) ? t('war schon vor dem Start da', 'was there before the start') : undefined),
                copied: copied.has(previewId),
              })
              const dedupe = parsed.iid || parsed.id
              if (!dedupe) continue

              if (!isPrimed) {
                before.add(dedupe)
                seen.add(dedupe)
                continue
              }

              if (seen.has(dedupe)) continue
              seen.add(dedupe)
              if (seen.size > 4000) {
                const drop = [...seen].slice(0, 1500)
                for (const k of drop) seen.delete(k)
              }
              newCount += 1
              if (skip || stakeUsd == null) continue
              const key = slipKey(parsed.outcomeIds)
              if (placedSlips.has(key)) {
                useCopyBetStore.getState().addLog(t(`Schon kopiert: ${parsed.event.slice(0, 48)}`, `Already copied: ${parsed.event.slice(0, 48)}`), 'info')
                continue
              }
              const copyUsd = resolveCopyStakeUsd(settings, stakeUsd)
              const cryptoAmount = usdToCurrency(copyUsd, settings.currency, rates)
              if (cryptoAmount == null) {
                useCopyBetStore.getState().addLog(
                  t(`Ausgelassen: kein Kurs für ${settings.currency.toUpperCase()}`, `Skipped: no rate for ${settings.currency.toUpperCase()}`),
                  'warning'
                )
                continue
              }
              if (settings.scanOnly) {
                useCopyBetStore.getState().addLog(
                  `${t('Passt', 'Matches')}: ${parsed.user}, ${formatTimes(parsed.odds)}, ${formatUsd(stakeUsd)}, ${parsed.event.slice(0, 72)}`,
                  'info'
                )
                continue
              }
              const invested = useCopyBetStore.getState().investedUsd
              const cap = Number(settings.maxInvestUsd) || 0
              if (cap > 0 && invested + copyUsd > cap) {
                useCopyBetStore.getState().addLog(
                  t(`Einsatz je Sitzung ausgeschöpft: ${formatUsd(invested)} von ${formatUsd(cap)}. Kopieren stoppt.`, `Stake per session used up: ${formatUsd(invested)} of ${formatUsd(cap)}. Copy stops.`),
                  'warning'
                )
                useCopyBetStore.getState().stop()
                break
              }
              const balance = useUserStore.getState().balances[settings.currency] ?? 0
              if (balance < cryptoAmount) {
                useCopyBetStore.getState().addLog(
                  t(`Das Guthaben in ${settings.currency.toUpperCase()} reicht nicht für ${formatUsd(copyUsd)}.`, `The balance in ${settings.currency.toUpperCase()} does not cover ${formatUsd(copyUsd)}.`),
                  'warning'
                )
                continue
              }
              // Während der Prüfung kann „Stoppen“ gedrückt worden sein.
              if (!active()) break
              try {
                const placed = await placeSportBetWithPolicy(
                  {
                    amount: Number(cryptoAmount.toFixed(8)),
                    currency: settings.currency,
                    outcomeIds: parsed.outcomeIds,
                    betType: 'sports',
                    oddsChange: settings.oddsChange,
                  },
                  { maxAttempts: 2 }
                )
                if (!placed.bet) throw new Error(t('Stake hat die Wette nicht angenommen.', 'Stake did not accept the bet.'))
                placedSlips.add(key)
                if (previewId) copied.add(previewId)
                const placedId = String(placed.bet?.id || '')
                if (placedId) {
                  const sportSlugs = [
                    ...new Set(
                      parsed.outcomes
                        .map((o) => String(o.fixture?.tournament?.category?.sport?.slug || ''))
                        .filter(Boolean)
                    ),
                  ]
                  recordPlacedBet({
                    id: placedId,
                    source: 'copy',
                    createdAt: Date.now(),
                    profile: useProfilesStore.getState().lastLoaded.copybet,
                    sport: sportSlugs.length === 1 ? sportSlugs[0] : sportSlugs.length > 1 ? 'mixed' : undefined,
                    legs: parsed.legs,
                    totalOdds: Number(placed.bet?.potentialMultiplier) || parsed.odds,
                    copiedUser: parsed.hidden ? 'Hidden' : parsed.user || undefined,
                    currency: settings.currency,
                    amount: Number(cryptoAmount.toFixed(8)),
                    stakeUsd: copyUsd,
                    result: 'pending',
                  })
                }
                useCopyBetStore.getState().bumpCopied(copyUsd)
                useCopyBetStore.getState().addLog(`${t('Kopiert', 'Copied')}: ${parsed.user || t('versteckter Spieler', 'hidden player')}, ${formatTimes(parsed.odds)}, ${t('Einsatz', 'stake')} ${formatUsd(copyUsd)}, ${parsed.event.slice(0, 72)}`, 'success')
                preview[preview.length - 1] = { ...preview[preview.length - 1], copied: true }
                const after = useCopyBetStore.getState().investedUsd
                if (cap > 0 && after >= cap) {
                  useCopyBetStore.getState().addLog(t(`Einsatz je Sitzung ausgeschöpft: ${formatUsd(after)} von ${formatUsd(cap)}. Kopieren stoppt.`, `Stake per session used up: ${formatUsd(after)} of ${formatUsd(cap)}. Copy stops.`), 'warning')
                  useCopyBetStore.getState().stop()
                  break
                }
                await sleep(COPY_PLACE_DELAY_MS, signal)
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err)
                useCopyBetStore.getState().addLog(`${t('Nicht kopiert', 'Not copied')}: ${msg.slice(0, 200)}`, 'error')
              }
            }
            if (!active()) break
            if (rows.length > 0) primed.add(feed)
          }
          if (!primedLogged && settings.ignoreExistingOnStart && primed.size === feeds.length) {
            primedLogged = true
            useCopyBetStore.getState().addLog(
              t(`${seen.size} Wetten standen schon da. Kopiert wird nur, was ab jetzt dazukommt.`, `${seen.size} bets were already there. Only new ones are copied from now on.`),
              'info'
            )
          }
          if (newCount) useCopyBetStore.getState().bumpScanned(newCount)
          useCopyBetStore.getState().setLastFeed(preview)
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err)
          useCopyBetStore.getState().addLog(`${t('Liste nicht geladen', 'List not loaded')}: ${msg.slice(0, 160)}`, 'error')
        }
        const wait = Math.max(1200, Number(useCopyBetStore.getState().settings.pollMs) || 2500)
        if (active()) await sleep(wait, signal)
      }
      useCopyBetStore.getState().addLog(t('Kopieren gestoppt', 'Copy stopped'), 'info')
    })()

    return () => {
      runningRef.current = false
      signal.cancelled = true
    }
  }, [isRunning])
}
