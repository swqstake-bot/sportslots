import type { OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import { workbenchOptionsToProfile } from './workbenchStops'
import { runProfile, type ProfileRunnerCallbacks } from '../profileRunner/runProfile'
import { runTurboProfile } from '../profileRunner/runTurboProfile'
import { isSequential, isTurboCompatibleGame, normalizeTurboSettings } from './turboConfig'
import { getT } from '../../../../../i18n/useT'
import type { SessionSignal } from './sessionSignal'

export type OriginalsSessionCallbacks = ProfileRunnerCallbacks & {
  onComboComplete?: () => void
}

/** Unified Automatic session — normal loop or turbo (parallel) mode. */
export async function runOriginalsSession(
  options: OriginalsWorkbenchOptions,
  currency: string,
  callbacks: OriginalsSessionCallbacks,
  signal: SessionSignal,
  usdRates?: Record<string, number>,
  accessToken?: string
): Promise<void> {
  const profileOpts = workbenchOptionsToProfile(options)
  profileOpts._workbench = true
  profileOpts._workbenchOptions = { ...options }
  if (options._workbenchSettings) {
    profileOpts._workbenchSettings = options._workbenchSettings
  }

  const turboOn = Boolean(options._workbenchSettings?.turboMode) && isTurboCompatibleGame(String(options.game ?? 'dice'))
  const sequential = isSequential(options)
  if (turboOn && sequential) {
    callbacks.onLog?.(getT()('Läuft ohne Turbo, weil die Einstellungen vom letzten Ergebnis abhängen.', 'Running without Turbo, because the settings depend on the last result.'))
  }
  if (turboOn && !sequential) {
    const ws = options._workbenchSettings!
    const turbo = normalizeTurboSettings({
      fireIntervalMs: ws.turboFireIntervalMs,
      maxInFlight: ws.turboMaxInFlight,
    })
    await runTurboProfile(
      profileOpts,
      currency,
      callbacks,
      signal,
      turbo,
      usdRates,
      accessToken
    )
    return
  }

  await runProfile(profileOpts, currency, callbacks, signal, usdRates, accessToken)
}
