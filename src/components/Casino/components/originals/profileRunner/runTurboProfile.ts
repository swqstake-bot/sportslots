/**
 * Turbo mode: fire bets in parallel without waiting for each API response.
 * Best for flat-bet wagering on single-shot originals (dice, limbo, plinko, …).
 */
import { hasStakeRate, missingRateMessage } from '../../../../../utils/stakeRate'
import { placeOriginalsBet } from '../engine/placeOriginalsBet'
import { resolveOriginalsRoundUsd, buildPlacementContext } from '../engine/originalsRoundResult'
import { checkWorkbenchStops } from '../engine/workbenchStops'
import type { OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import { createScriptHouseBetIdBridge } from '../scriptEngine/scriptHouseBetIdBridge'
import type { ProfileRunnerCallbacks } from './runProfile'
import { isTurboCompatibleGame, isRateLimitError, TURBO_RATE_LIMIT_COOLDOWN_MS, TURBO_RATE_LIMIT_INTERVAL_BUMP_MS, turboSpawnRatePerSec } from '../engine/turboConfig'
import { waitWhilePaused, type SessionSignal } from '../engine/sessionSignal'
import { fetchPacksProgress } from '../../../api/stakeOriginalsBets'
import {
  PACKS_TOTAL_CARDS,
  PACKS_PROGRESS_LOG_INTERVAL_MS,
  formatPacksProgressLog,
  isPacksCollectionComplete,
  packsCollectedFromBetApi,
  packsHuntAmountForCurrency,
  packsNewCardIdsFromBetApi,
  packsRemaining,
  publishPacksProgress,
} from '../../../utils/packsProgress'
import { isGoldCoinCurrency } from '../../../utils/currencyMeta'
import { getT } from '../../../../../i18n/useT'

function optFrom(opts: Record<string, unknown>, key: string, fallback: number): number {
  const v = opts[key]
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function usdToCurrencyAmount(usd: number, currency: string, usdRates?: Record<string, number>): number {
  if (!(usd > 0)) return usd
  // GC/SC: native major (HAR packs bet amount 1000 gold / 0.1 sweeps) — ignore Stake FX baseRate.
  if (isGoldCoinCurrency(currency)) return Math.round(usd * 100) / 100
  const rate = usdRates?.[currency.toLowerCase()]
  if (rate && rate > 0) return usd / rate
  return usd
}

const TURBO_MAX_BET_ERRORS = 8

export type TurboSettings = {
  fireIntervalMs: number
  maxInFlight: number
}

export async function runTurboProfile(
  options: Record<string, unknown>,
  currency: string,
  callbacks: ProfileRunnerCallbacks,
  signal: SessionSignal,
  turbo: TurboSettings,
  usdRates?: Record<string, number>,
  accessToken?: string
): Promise<void> {
  const game = String(options.game || 'dice').toLowerCase()
  if (!isTurboCompatibleGame(game)) {
    callbacks.onLog?.(getT()(`Turbo gibt es für ${game} nicht.`, `Turbo is not available for ${game}.`))
    return
  }

  if (!hasStakeRate(currency || 'usdc', usdRates)) {
    callbacks.onLog?.(missingRateMessage(currency))
    return
  }

  const houseBetBridge = createScriptHouseBetIdBridge(accessToken, callbacks.onBetShareId)
  const cur = (currency || 'usdc').toLowerCase()
  const workbenchOptions: OriginalsWorkbenchOptions = {
    ...((options._workbenchOptions ?? {}) as OriginalsWorkbenchOptions),
    game,
  }
  const wbSettings = (options._workbenchSettings ?? {}) as { maxFiatBetSize?: number }
  const capBetUsd = (usd: number): number => {
    const max = wbSettings.maxFiatBetSize ?? 0
    return max > 0 && usd > max ? max : usd
  }

  const initialBetUsd = (() => {
    for (const v of [options.initialBetSize, options.betSize]) {
      if (v === undefined || v === null || v === '') continue
      const n = Number(v)
      if (Number.isFinite(n) && n >= 0) return n
    }
    return 0.01
  })()
  const huntPacksCards = !!workbenchOptions.huntPacksCards && game === 'packs'
  const huntPacksStake = huntPacksCards ? packsHuntAmountForCurrency(cur) : 0
  const effectiveInitialBetUsd = huntPacksCards ? huntPacksStake : initialBetUsd
  let numberOfBets = Math.max(0, optFrom(options, 'numberOfBets', 0))
  if (huntPacksCards) numberOfBets = 0
  const stopOnProfit = optFrom(options, 'stopOnProfit', 0)
  const stopOnLoss = optFrom(options, 'stopOnLoss', 0)
  const stopOnTotalWagered = optFrom(options, 'stopOnTotalWagered', 0)
  let lastPacksCollected: number | null = null
  let lastPacksProgressLogAt = 0
  let packsNewSinceLog: number[] = []

  if (huntPacksCards) {
    callbacks.onLog?.(
      getT()(`Sammelt Karten mit Turbo und ${huntPacksStake} ${cur.toUpperCase()}, bis alle ${PACKS_TOTAL_CARDS} da sind.`, `Collecting cards with Turbo at ${huntPacksStake} ${cur.toUpperCase()} until all ${PACKS_TOTAL_CARDS} are found.`)
    )
    try {
      const prog = await fetchPacksProgress()
      lastPacksCollected = prog.collected
      lastPacksProgressLogAt = Date.now()
      publishPacksProgress(prog.collected)
      const rem = packsRemaining(prog.collected)
      callbacks.onLog?.(
        rem > 0
          ? getT()(`Karten: ${prog.collected} von ${PACKS_TOTAL_CARDS}, ${rem} fehlen.`, `Cards: ${prog.collected} of ${PACKS_TOTAL_CARDS}, ${rem} missing.`)
          : getT()(`Die Sammlung ist schon vollständig.`, `The collection is already complete.`)
      )
      if (isPacksCollectionComplete(prog.collected)) {
        callbacks.onLog?.(getT()('Gestoppt, alle Karten sind da.', 'Stopped, all cards are collected.'))
        return
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      callbacks.onLog?.(getT()(`Stand der Sammlung nicht abrufbar: ${msg.slice(0, 120)}`, `Collection progress unavailable: ${msg.slice(0, 120)}`))
    }
  }

  const sessionStartMs = Date.now()
  let rollNumber = 0
  const betIndexOffset = Math.max(0, optFrom(options, '_betIndexOffset', 0))
  const toBetListIndex = (localRoll: number) => localRoll + betIndexOffset
  let inFlight = 0
  let stopped = false
  let profitUsd = 0
  let totalWageredUsd = 0
  let wins = 0
  let losses = 0
  let maxMulti = 0
  let maxWinUsd = 0
  let maxRoundProfitUsd = 0
  let maxBetUsd = 0
  let longestWinStreak = 0
  let currentStreak = 0
  let lastWin = false
  let lastMultiForStop = 0
  let lastBetIdStr = ''
  let peakProfitUsd = 0

  let processChain: Promise<void> = Promise.resolve()

  const enqueueProcess = (fn: () => void | Promise<void>) => {
    processChain = processChain.then(fn).catch(() => {})
  }

  const emitStats = () => {
    const sessionElapsedMs = Date.now() - sessionStartMs
    const completed = wins + losses
    const betsPerSec = sessionElapsedMs >= 200 ? completed / (sessionElapsedMs / 1000) : 0
    callbacks.onStats?.({
      bets: completed,
      profit: profitUsd,
      wins,
      losses,
      totalWagered: totalWageredUsd,
      maxMulti,
      maxB2bMulti: 0,
      maxWinUsd,
      maxRoundProfitUsd,
      maxBetUsd,
      longestB2bStreak: 0,
      longestWinStreak,
      currentB2bStreak: 0,
      sessionElapsedMs,
      betsPerSec,
      b2bSecuredUsd: 0,
      rtp: totalWageredUsd > 0 ? (totalWageredUsd + profitUsd) / totalWageredUsd : 0,
    })
  }

  const checkStop = (): boolean => {
    if (stopOnProfit > 0 && profitUsd >= stopOnProfit) {
      callbacks.onLog?.(getT()(`Gestoppt: ${profitUsd.toFixed(4)} $ Gewinn`, `Stopped: profit of $${profitUsd.toFixed(4)}`))
      return true
    }
    if (stopOnLoss > 0 && profitUsd <= -stopOnLoss) {
      callbacks.onLog?.(getT()(`Gestoppt: ${Math.abs(profitUsd).toFixed(4)} $ Verlust`, `Stopped: loss of $${Math.abs(profitUsd).toFixed(4)}`))
      return true
    }
    if (stopOnTotalWagered > 0 && totalWageredUsd >= stopOnTotalWagered) {
      callbacks.onLog?.(getT()(`Gestoppt: ${totalWageredUsd.toFixed(2)} $ Umsatz`, `Stopped: $${totalWageredUsd.toFixed(2)} wagered`))
      return true
    }
    const stopReason = checkWorkbenchStops(workbenchOptions, {
      profitUsd,
      peakProfitUsd,
      totalWageredUsd,
      lastMulti: lastMultiForStop,
      lastBetId: lastBetIdStr,
      lastWin,
      rollNumber: wins + losses,
      b2bProduct: 0,
      b2bStreak: 0,
    })
    if (stopReason) {
      callbacks.onLog?.(getT()(`Gestoppt: ${stopReason}`, `Stopped: ${stopReason}`))
      return true
    }
    return false
  }

  let effectiveFireIntervalMs = turbo.fireIntervalMs
  let effectiveMaxInFlight = turbo.maxInFlight
  let rateLimitHits = 0
  let betErrorsInRow = 0

  callbacks.onLog?.(
    getT()(`Turbo: bis zu ${effectiveMaxInFlight} gleichzeitig, etwa ${turboSpawnRatePerSec(effectiveFireIntervalMs).toFixed(1)} pro Sekunde, Einsatz immer ${effectiveInitialBetUsd.toFixed(4)} $.`, `Turbo: up to ${effectiveMaxInFlight} at once, about ${turboSpawnRatePerSec(effectiveFireIntervalMs).toFixed(1)} per second, stake always $${effectiveInitialBetUsd.toFixed(4)}.`)
  )

  const handleRateLimit = async () => {
    rateLimitHits++
    effectiveFireIntervalMs = Math.min(500, effectiveFireIntervalMs + TURBO_RATE_LIMIT_INTERVAL_BUMP_MS)
    effectiveMaxInFlight = Math.max(1, effectiveMaxInFlight - 1)
    callbacks.onLog?.(
      getT()(`Stake bremst, Turbo wird langsamer: ${effectiveFireIntervalMs} ms, ${effectiveMaxInFlight} gleichzeitig.`, `Stake limits requests, Turbo slows down: ${effectiveFireIntervalMs} ms, ${effectiveMaxInFlight} at once.`)
    )
    if (rateLimitHits >= 2) {
      callbacks.onLog?.(getT()(`${TURBO_RATE_LIMIT_COOLDOWN_MS / 1000} s Pause, Stake bremst.`, `Pausing ${TURBO_RATE_LIMIT_COOLDOWN_MS / 1000}s, Stake limits requests.`))
      await sleep(TURBO_RATE_LIMIT_COOLDOWN_MS)
      rateLimitHits = 0
    }
  }

  const fireBet = () => {
    if (signal.cancelled || stopped) return
    rollNumber++
    const betIndex = toBetListIndex(rollNumber)
    const betSizeUsd = huntPacksCards ? huntPacksStake : capBetUsd(effectiveInitialBetUsd)
    const amountMajor = usdToCurrencyAmount(betSizeUsd, cur, usdRates)
    inFlight++

    houseBetBridge.registerPending({ betIndex, at: Date.now(), game })

    const betOpts: OriginalsWorkbenchOptions = {
      ...workbenchOptions,
      game,
      initialBetSize: betSizeUsd,
      betSize: betSizeUsd,
      // Das Ziel gilt, nicht eine übrig gebliebene Zahl aus einem älteren Profil.
      ...(game === 'dice' && Number(workbenchOptions.targetMultiplier) > 1 ? { rollUnder: 99 / Number(workbenchOptions.targetMultiplier) } : {}),
      ...(huntPacksCards ? { numberOfBets: 0 } : {}),
    }

    void placeOriginalsBet(game, betOpts as Record<string, unknown>, amountMajor, cur, signal, callbacks.onLog)
      .then((placed) => {
        betErrorsInRow = 0
        houseBetBridge.linkBetApiId(
          betIndex,
          placed.betApi?.id ?? placed.betApi?.betApiId ?? placed.betIid
        )
        enqueueProcess(() => {
          if (signal.cancelled) return
          const placementCtx = buildPlacementContext(game, betOpts as Record<string, unknown>)
          const round = resolveOriginalsRoundUsd(
            placed.betApi,
            placed.wageredMajor ?? amountMajor,
            placed.payout ?? 0,
            cur,
            usdRates,
            game,
            placementCtx
          )
          const wageredUsdThisRound = round.wageredUsd
          const payoutUsd = round.payoutUsd
          const multi = round.multi
          const win = round.win
          const roundProfitUsd = payoutUsd - wageredUsdThisRound

          totalWageredUsd += wageredUsdThisRound
          profitUsd += roundProfitUsd
          peakProfitUsd = Math.max(peakProfitUsd, profitUsd)
          if (win) {
            wins++
            currentStreak = lastWin ? currentStreak + 1 : 1
          } else {
            losses++
            currentStreak = lastWin ? -1 : currentStreak - 1
          }
          lastWin = win
          maxMulti = Math.max(maxMulti, multi)
          maxBetUsd = Math.max(maxBetUsd, wageredUsdThisRound)
          if (win) {
            maxWinUsd = Math.max(maxWinUsd, payoutUsd)
            if (roundProfitUsd > 0) maxRoundProfitUsd = Math.max(maxRoundProfitUsd, roundProfitUsd)
          }
          if (currentStreak > 0) longestWinStreak = Math.max(longestWinStreak, currentStreak)
          lastMultiForStop = multi
          const betShareId = houseBetBridge.getShareId(betIndex)
          lastBetIdStr = betShareId ?? placed.betIid ?? ''
          callbacks.onBetPlaced?.({
            iid: placed.betIid,
            betId: betShareId,
            payout: round.payout,
            amount: placed.wageredMajor,
            game,
            betIndex,
            betSizeUsd: wageredUsdThisRound,
            payoutUsd,
            roundProfitUsd,
            profitUsd,
            multi,
            b2bMulti: 0,
            win,
            kenoPicks: round.kenoPicks,
            kenoDrawn: round.kenoDrawn,
            kenoHits: round.kenoHits,
            diceTarget: round.diceTarget,
            diceResult: round.diceResult,
            limboTarget: round.limboTarget,
            limboResult: round.limboResult,
            minesCount: round.minesCount,
            diamondsCount: round.diamondsCount,
            minesSelected: round.minesSelected,
            minesLocations: round.minesLocations,
            hiloCards: round.hiloCards,
            hiloRank: round.hiloRank,
            hiloSuit: round.hiloSuit,
          })
          emitStats()
          if (huntPacksCards) {
            const collected = packsCollectedFromBetApi(placed.betApi)
            const newIds = packsNewCardIdsFromBetApi(placed.betApi)
            if (newIds.length) packsNewSinceLog.push(...newIds)
            if (collected != null) {
              const now = Date.now()
              const due =
                lastPacksProgressLogAt === 0 ||
                now - lastPacksProgressLogAt >= PACKS_PROGRESS_LOG_INTERVAL_MS ||
                isPacksCollectionComplete(collected)
              if (due) {
                publishPacksProgress(collected)
                callbacks.onLog?.(
                  formatPacksProgressLog(collected, {
                    newIds: packsNewSinceLog,
                    prevCollected: lastPacksCollected,
                  })
                )
                lastPacksCollected = collected
                packsNewSinceLog = []
                lastPacksProgressLogAt = now
              }
              if (isPacksCollectionComplete(collected)) {
                callbacks.onLog?.(
                  getT()(`Gestoppt, alle Karten sind da.`, `Stopped, all cards are collected.`)
                )
                stopped = true
              }
            }
          }
          if (checkStop()) stopped = true
          else if (win && signal.stopOnNextWin && !stopped) {
            stopped = true
            callbacks.onLog?.(getT()('Gestoppt nach dem Gewinn.', 'Stopped after the win.'))
          }
        })
      })
      .catch(async (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e)
        if (isRateLimitError(e)) {
          await handleRateLimit()
        } else {
          callbacks.onLog?.(getT()(`Einsatz abgelehnt: ${msg.slice(0, 120)}`, `Bet rejected: ${msg.slice(0, 120)}`))
          betErrorsInRow++
          // Sonst feuert Turbo bei leerem Guthaben oder Netzfehler endlos weiter.
          if (!stopped && (/insufficient|balance|not enough/i.test(msg) || betErrorsInRow >= TURBO_MAX_BET_ERRORS)) {
            stopped = true
            callbacks.onLog?.(getT()(`Gestoppt: ${msg.slice(0, 120)}`, `Stopped: ${msg.slice(0, 120)}`))
          }
        }
      })
      .finally(() => {
        inFlight--
      })
  }

  try {
    while (!signal.cancelled && !stopped) {
      // Nach gesetzten, nicht nach gewerteten Runden: eine fehlgeschlagene Runde ließe den Lauf sonst hängen.
      if (numberOfBets > 0 && rollNumber >= numberOfBets && inFlight === 0) break
      if (numberOfBets > 0 && rollNumber >= numberOfBets && inFlight > 0) {
        await sleep(20)
        continue
      }

      if (signal.paused) {
        if (await waitWhilePaused(signal)) break
        continue
      }
      if (inFlight < effectiveMaxInFlight && (numberOfBets === 0 || rollNumber < numberOfBets)) {
        fireBet()
        await sleep(effectiveFireIntervalMs)
      } else {
        await sleep(15)
      }
    }

    while (inFlight > 0 && !signal.cancelled) {
      await sleep(30)
    }
    await processChain
  } finally {
    houseBetBridge.dispose()
    callbacks.onLog?.(getT()(`Turbo fertig, ${wins + losses} Einsätze.`, `Turbo finished, ${wins + losses} bets.`))
  }
}
