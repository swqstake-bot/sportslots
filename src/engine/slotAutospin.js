/**
 * Spin-Schleife eines Slots, unabhängig von React.
 * Die Oberfläche übergibt Einstellungen und hört über `on.*` zu. So kann der Lauf
 * weiterspielen, auch wenn die Seite, die ihn zeigt, nicht gezeichnet wird.
 */
import { getT } from '../i18n/useT'
import { getEffectiveBetAmount } from '../components/Casino/constants/bet'
import { parseBetResponse } from '../components/Casino/utils/parseBetResponse'
import { describeFsGamble, isFsGambleWon } from '../components/Casino/utils/pragmaticFsGamble'
import { logApiCall, saveBonusLog, isSaveBonusLogsEnabled } from '../components/Casino/utils/apiLogger'
import { saveSlotSpinSample, saveBonusSpinSample, saveUndetectedHighWinSample } from '../components/Casino/utils/slotSpinSamples'
import { notifyBonusHit } from '../components/Casino/utils/notifications'
import {
  hasAnyStakeRgsSeedOption,
  resolveStakeRgsGameId,
  rotateStakeRgsSeedAndRefreshSession,
  shouldDeferStakeRgsSeedReset,
  shouldTriggerStakeRgsSeedReset,
} from '../components/Casino/utils/stakeRgsSeedRotate'

/**
 * @param {object} run
 * @param {object} run.provider Provider mit startSession/placeBet
 * @param {object} run.settings Autospin-Einstellungen wie in SlotControl.getSettings()
 * @param {{ wageredUsd: number, wonUsd: number }} run.baseline Summen der Session vor diesem Lauf
 * @param {() => boolean} run.isCurrentRun false, sobald „Stop all“ oder ein neuer Lauf diesen ersetzt hat
 * @param {object} run.on Rückmeldungen: session, liveSession, spin, stats, stopBet, progress, message, warning, bonus, logRefresh
 * @returns {Promise<{ session: object, lastData: object | null, spinsDone: number }>}
 */
export async function runSlotAutospin({
  provider,
  providerId,
  slot,
  accessToken,
  sourceCurrency,
  targetCurrency,
  session,
  bet,
  settings,
  baseline,
  startedAt,
  isStakeEngine,
  fsGambleSupported,
  toUsdMajor,
  hasFullSamples,
  isCancelled,
  isCurrentRun,
  requestCancel,
  on,
}) {
  const {
    autospinCount,
    autospinDelayMs,
    autospinStopOnBonus,
    autospinMinScatter,
    autospinStopOnMulti,
    autospinStopMultiOnlyAt010Usd,
    autospinStopMultiplier,
    autospinStopOnWin,
    autospinStopOnLoss,
    autospinStopOnStreak,
    autospinStopStreakCount,
    autospinStopStreakType,
    sessionRefreshSpins,
    autospinStopOnProfit,
    autospinStopProfitValue,
    autospinStopOnNetLoss,
    autospinStopLossValue,
    autospinStopOnMinutes,
    autospinStopMinutes,
    seedChangeAfterSpins,
    seedChangeOnMultiplier,
    seedChangeAfterWins,
    seedChangeAfterLosses,
    seedChangeAfterWinStreak,
    seedChangeAfterLossStreak,
    seedResetOnLoss,
    rgsClientSeed,
    extraBet,
    fsGambleTarget,
  } = settings
  let currentSession = session
  let spinsDone = 0
  let spinsSinceRefresh = 0
  let winStreak = 0
  let lossStreak = 0
  let spinsSinceSeed = 0
  let winsSinceSeed = 0
  let lossesSinceSeed = 0
  /** Set when a seed trigger fired during an open bonus/FS round — rotate on next closed spin. */
  let seedResetPending = false
  // Summen in USD-Cent (wie stats.totalWagered / totalWon) – konsistent mit Autospin Profit/Loss-Schwellen (ganze USD × 100)
  let aggWageredUsd = Number(baseline.wageredUsd) || 0
  let aggWonUsd = Number(baseline.wonUsd) || 0
  let lastAutospinData = null
  const seedOptsActive =
    isStakeEngine &&
    hasAnyStakeRgsSeedOption({
      seedChangeAfterSpins,
      seedChangeOnMultiplier,
      seedChangeAfterWins,
      seedChangeAfterLosses,
      seedChangeAfterWinStreak,
      seedChangeAfterLossStreak,
      seedResetOnLoss,
    })
  const resetSeedCounters = () => {
    spinsSinceSeed = 0
    winsSinceSeed = 0
    lossesSinceSeed = 0
    seedResetPending = false
  }
  const t = getT()
  // Ein Verlust-Limit ohne Wechselkurs könnte nie greifen: dann lieber nicht weiterspielen.
  const lossLimitBlind = () => autospinStopOnNetLoss
    && toUsdMajor(getEffectiveBetAmount(bet, extraBet, slot.slug, currentSession), String(targetCurrency || 'usd').toLowerCase()) == null
  while ((autospinCount === 0 || spinsDone < autospinCount) && !isCancelled()) {
    try {
      if (lossLimitBlind()) {
        on.message(t(
          `Gestoppt: Für ${String(targetCurrency).toUpperCase()} fehlt gerade der Wechselkurs, das Verlust-Limit lässt sich nicht prüfen. Versuch es gleich noch einmal.`,
          `Autospin stopped: no exchange rate for ${String(targetCurrency).toUpperCase()} yet, so the loss limit cannot be checked. Try again in a moment.`
        ))
        break
      }
      if (sessionRefreshSpins > 0 && spinsSinceRefresh >= sessionRefreshSpins) {
        let newSession
        try {
          newSession = await provider.startSession(accessToken, slot.slug, sourceCurrency, targetCurrency, {
            gameName: slot.name,
          })
        } catch (refreshErr) {
          // No long artificial cooldown here; otherwise autospin feels much slower than manual spin.
          await new Promise((r) => setTimeout(r, 150))
          newSession = await provider.startSession(accessToken, slot.slug, sourceCurrency, targetCurrency, {
            gameName: slot.name,
          })
        }
        currentSession = newSession
        if (isCancelled()) break
        on.session(newSession)
        spinsSinceRefresh = 0
      }

      const isNolimit = providerId === 'nolimit' || String(slot?.slug || '').toLowerCase().startsWith('nolimit-')
      const placeBetOpts = {
        slotSlug: slot.slug,
        fastPath: true,
        ...(fsGambleSupported ? { fsGambleTarget } : {}),
        ...(autospinStopOnBonus ? { skipContinueOnBonus: true } : {}),
        ...(isNolimit && autospinStopOnBonus ? { stopOnBonus: true } : {}),
        ...(autospinStopOnBonus && autospinMinScatter >= 1
          ? { skipContinueIfBonusMinScatter: autospinMinScatter }
          : {}),
      }
      const result = await provider.placeBet(currentSession, bet, extraBet, false, placeBetOpts)
      const { data, nextSeq, session: updatedSession } = result
      lastAutospinData = data
      const fsGamble = data?._pragmatic?.fsGamble
      if (fsGamble) on.warning(`Spin ${spinsDone + 1}: ${describeFsGamble(fsGamble)}`)
      currentSession = updatedSession || { ...currentSession, seq: nextSeq }
      if (isCurrentRun()) on.liveSession(currentSession)
      spinsSinceRefresh += 1
      const effectiveBet = getEffectiveBetAmount(bet, extraBet, slot.slug, currentSession)
      const parsed = parseBetResponse(data, effectiveBet)
      const bonusMeetsScatter = autospinMinScatter <= 0 ||
        (parsed.scatterCount != null && parsed.scatterCount >= autospinMinScatter) ||
        (parsed.scatterCount == null && parsed.isBonus)
      // Gewonnener Freispiel-Gamble stoppt immer, sonst würde der Bot die Freispiele selbst abspielen.
      const stopForBonus =
        isFsGambleWon(data) ||
        !!(autospinStopOnBonus && (parsed.shouldStopOnBonus ?? parsed.isBonus) && bonusMeetsScatter)

      // Atomar mit stoppedBonus anlegen — kein Win vor Bonus-Open, kein späteres Patch-Race.
      on.spin(
        stopForBonus
          ? {
              ...parsed,
              isBonus: true,
              stoppedBonus: true,
              winAmount: 0,
              rawWinAmount: parsed.winAmount ?? 0,
            }
          : parsed
      )

      if (isSaveBonusLogsEnabled() && parsed.isBonus) {
        saveBonusLog({
          slotSlug: slot.slug,
          slotName: slot.name,
          betAmount: bet,
          effectiveBet,
          request: { betAmount: bet, extraBet },
          response: data,
          parsed: { isBonus: parsed.isBonus, scatterCount: parsed.scatterCount, bonusFeatureId: parsed.bonusFeatureId },
        })
        on.logRefresh()
      }
      if (!hasFullSamples()) {
        saveSlotSpinSample({ slotSlug: slot.slug, slotName: slot.name, providerId: slot.providerId, request: { betAmount: bet, extraBet, ...placeBetOpts }, response: data, skipIfFull: true })
      }
      if (parsed.isBonus) saveBonusSpinSample({ slotSlug: slot.slug, slotName: slot.name, providerId: slot.providerId, request: { betAmount: bet, extraBet, ...placeBetOpts }, response: data })
      else saveUndetectedHighWinSample(parsed, { slotSlug: slot.slug, slotName: slot.name, providerId: slot.providerId, request: { betAmount: bet, extraBet, ...placeBetOpts }, response: data })

      let winAmount = stopForBonus ? 0 : parsed.winAmount
      // Kein Balance-Delta-Fallback: Vault-Auszahlungen würden als Win erscheinen

      const betCurr = (parsed.currencyCode || targetCurrency || 'usd').toLowerCase()
      const betUsdRaw = toUsdMajor(effectiveBet, betCurr)
      const winUsdRaw = toUsdMajor(winAmount, betCurr)
      const hasBetUsd = typeof betUsdRaw === 'number' && Number.isFinite(betUsdRaw)
      const hasWinUsd = typeof winUsdRaw === 'number' && Number.isFinite(winUsdRaw)
      const betUsd = hasBetUsd ? betUsdRaw : 0
      const winUsd = hasWinUsd ? winUsdRaw : 0
      const netAfterUsd = (aggWonUsd + winUsd) - (aggWageredUsd + betUsd)
      const profitThresholdUsd = Math.max(0, autospinStopProfitValue)
      const lossThresholdUsd = Math.max(0, autospinStopLossValue)

      if (stopForBonus) {
        // Bonus im letzten Spin vor „Stop all“: auch ein inzwischen neu gestarteter Lauf darf nicht darüber hinweg drehen.
        requestCancel()
        if (isStakeEngine) {
          on.stopBet({ ...parsed, winAmount: 0, stoppedBonus: true }, { stoppedBonus: true })
        }
        on.message(t(
          `Bonus${parsed.scatterCount != null ? ` (${parsed.scatterCount} Scatter)` : ''} nach ${spinsDone + 1} Spins`,
          `Autospin stopped: bonus${parsed.scatterCount != null ? ` (${parsed.scatterCount} scatters)` : ''} hit after ${spinsDone + 1} spin(s)`
        ))
        on.bonus({
          slotSlug: slot.slug,
          slotName: slot.name,
          roundId: parsed.roundId ?? null,
          betAmount: parsed.betAmount ?? effectiveBet,
          currencyCode: parsed.currencyCode || targetCurrency || null,
          scatterCount: parsed.scatterCount ?? null,
          at: Date.now(),
        })
        notifyBonusHit(slot.name, spinsDone + 1)
        on.logRefresh()
        break
      }

      if (autospinStopOnProfit && netAfterUsd >= profitThresholdUsd) {
        on.stopBet({ ...parsed, winAmount })
        on.message(t(`Gewinnziel erreicht nach ${spinsDone + 1} Spins`, `Autospin stopped: profit reached after ${spinsDone + 1} spin(s)`))
        on.logRefresh()
        break
      }
      if (autospinStopOnNetLoss && netAfterUsd <= -lossThresholdUsd) {
        on.stopBet({ ...parsed, winAmount })
        on.message(t(`Verlust-Limit erreicht nach ${spinsDone + 1} Spins`, `Autospin stopped: loss limit reached after ${spinsDone + 1} spin(s)`))
        on.logRefresh()
        break
      }

      if (autospinStopOnMulti && winAmount > 0 && effectiveBet > 0) {
        const mult = winAmount / effectiveBet
        const stakeOkForMultiStop =
          !autospinStopMultiOnlyAt010Usd ||
          (hasBetUsd && betUsd >= 0.09 && betUsd <= 0.11)
        if (mult >= autospinStopMultiplier && stakeOkForMultiStop) {
          on.stopBet({ ...parsed, winAmount })
          const stakeHint = autospinStopMultiOnlyAt010Usd ? ' (~$0.10 stake)' : ''
          on.message(
            t(
              `${mult.toFixed(1).replace('.', ',')}× getroffen nach ${spinsDone + 1} Spins`,
              `Autospin stopped: ${mult.toFixed(1)}x (>=${autospinStopMultiplier}x)${stakeHint} after ${spinsDone + 1} spin(s)`
            )
          )
          on.logRefresh()
          break
        }
      }

      const isWin = winAmount > 0
      if (isWin) {
        winStreak += 1
        lossStreak = 0
      } else {
        lossStreak += 1
        winStreak = 0
      }

      if (autospinStopOnWin && isWin) {
        on.stopBet({ ...parsed, winAmount })
        on.message(t(`Gewinn nach ${spinsDone + 1} Spins`, `Autospin stopped: win after ${spinsDone + 1} spin(s)`))
        on.logRefresh()
        break
      }
      if (autospinStopOnLoss && !isWin) {
        on.stopBet({ ...parsed, winAmount })
        on.message(t(`Verlust nach ${spinsDone + 1} Spins`, `Autospin stopped: loss after ${spinsDone + 1} spin(s)`))
        on.logRefresh()
        break
      }
      if (autospinStopOnMinutes && Math.floor((Date.now() - startedAt) / 60000) >= Math.max(1, autospinStopMinutes || 0)) {
        on.stopBet({ ...parsed, winAmount })
        on.message(t(`Zeit abgelaufen nach ${spinsDone + 1} Spins`, `Autospin stopped: time limit reached after ${spinsDone + 1} spin(s)`))
        on.logRefresh()
        break
      }
      if (autospinStopOnStreak) {
        const n = Math.max(1, autospinStopStreakCount || 1)
        const hit =
          (autospinStopStreakType === 'win' && winStreak >= n) ||
          (autospinStopStreakType === 'loss' && lossStreak >= n)
        if (hit) {
          on.stopBet({ ...parsed, winAmount })
          on.message(t(
            `${n} ${autospinStopStreakType === 'win' ? 'Gewinne' : 'Verluste'} in Folge nach ${spinsDone + 1} Spins`,
            `Autospin stopped: ${n}x ${autospinStopStreakType === 'win' ? 'win' : 'loss'} streak after ${spinsDone + 1} spin(s)`
          ))
          on.logRefresh()
          break
        }
      }

      on.stats(data, bet, extraBet)
      spinsDone += 1
      if (hasBetUsd && hasWinUsd) {
        aggWageredUsd += betUsd
        aggWonUsd += winUsd
      }

      if (seedOptsActive && !isCancelled()) {
        spinsSinceSeed += 1
        if (isWin) winsSinceSeed += 1
        else lossesSinceSeed += 1
        const multi = effectiveBet > 0 && winAmount > 0 ? winAmount / effectiveBet : 0
        const seedTrigger =
          seedResetPending ||
          shouldTriggerStakeRgsSeedReset({
            spinsSinceSeed,
            winsSinceSeed,
            lossesSinceSeed,
            winStreak,
            lossStreak,
            isWin,
            multi,
            seedChangeAfterSpins,
            seedChangeOnMultiplier,
            seedChangeAfterWins,
            seedChangeAfterLosses,
            seedChangeAfterWinStreak,
            seedChangeAfterLossStreak,
            seedResetOnLoss,
          })
        if (seedTrigger) {
          const rawRound = data?._stakeEngine?.raw?.round
          if (shouldDeferStakeRgsSeedReset(rawRound)) {
            // Keep intent (multi / every-loss / streak) until the base round closes.
            seedResetPending = true
            logApiCall({
              type: `${slot.providerId}/seed`,
              endpoint: 'deferSeedReset',
              request: { reason: 'open_bonus_or_fs' },
              response: null,
              error: null,
              durationMs: null,
            })
          } else {
            const rotated = await rotateStakeRgsSeedAndRefreshSession({
              gameId: resolveStakeRgsGameId(slot, currentSession),
              clientSeed: rgsClientSeed,
              slug: slot.slug,
              slotName: slot.name,
              startSession: (token, slug, source, target) =>
                provider.startSession(token, slug, source, target, { gameName: slot.name }),
              accessToken,
              sourceCurrency: sourceCurrency,
              targetCurrency: targetCurrency,
              log: (msg) => {
                logApiCall({
                  type: `${slot.providerId}/seed`,
                  endpoint: 'rotateSeed',
                  request: { msg },
                  response: null,
                  error: null,
                  durationMs: null,
                })
              },
            })
            if (rotated?.ok && rotated.session) {
              currentSession = rotated.session
              if (!isCurrentRun()) break
              on.liveSession(currentSession)
              on.session(rotated.session)
              spinsSinceRefresh = 0
              resetSeedCounters()
            } else if (rotated?.error) {
              on.warning(`Seed reset failed: ${rotated.error}`)
              resetSeedCounters()
            }
            on.logRefresh()
          }
        }
      }

      if (!isCurrentRun()) break
      if (spinsDone % 4 === 0 || (autospinCount > 0 && spinsDone === autospinCount)) {
        on.session(currentSession)
        on.progress(spinsDone)
      }
    } catch (err) {
      if (!isCurrentRun()) break
      const msg = err?.userMessage || err?.message || 'Spin failed'
      on.message(t(`${msg} (nach ${spinsDone} Spins)`, `${msg} (after ${spinsDone} spins)`))
      if (err?.retryable) on.warning('Autospin used retry mode due to provider latency.')
      if (err?.sessionClosed) on.session(null)
      logApiCall({ type: `${slot.providerId}/autospin`, endpoint: 'placeBet', request: { betAmount: bet }, response: null, error: msg, durationMs: null })
      on.logRefresh()
      break
    }

    if ((autospinCount === 0 || spinsDone < autospinCount) && !isCancelled()) {
      const delayMs = Math.max(0, Math.min(60_000, Number(autospinDelayMs) || 0))
      if (delayMs > 0) {
        const end = Date.now() + delayMs
        while (Date.now() < end && !isCancelled()) {
          await new Promise((r) => setTimeout(r, Math.min(50, end - Date.now())))
        }
      } else {
        await new Promise((r) => setTimeout(r, 0))
      }
    }
  }

  return { session: currentSession, lastData: lastAutospinData, spinsDone }
}
