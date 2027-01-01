import type { OriginalsBettingMode, OriginalsWorkbenchOptions } from '../schema/workbenchOptions'
import { DEFAULT_ORIGINALS_GAME } from '../registry/originalsRegistry'
import {
  DEFAULT_TURBO_FIRE_INTERVAL_MS,
  DEFAULT_TURBO_MAX_IN_FLIGHT,
  normalizeTurboSettings,
} from '../engine/turboConfig'

const KEY_GAME = 'originalsWorkbenchGame'
const KEY_MODE = 'originalsWorkbenchMode'
const KEY_SETTINGS = 'originalsWorkbenchSettings'

export type WorkbenchSettings = {
  currency: string
  requestInterval: number
  /** @deprecated Use turboMode — kept for saved settings migration */
  requestIntervalAsyncMode: number
  /** @deprecated Use turboMode */
  asyncMode: boolean
  turboMode: boolean
  turboFireIntervalMs: number
  turboMaxInFlight: number
  clientSeed: string
  maxFiatBetSize: number
  soundOnWin: boolean
  soundOnLoss: boolean
  forceRestartBetting: boolean
  /** Delay in seconds before auto-restart after session ends. Default 15. */
  forceRestartDelaySeconds: number
  /** How many ms to add to requestInterval on each 429. Default 10. */
  requestIntervalRateLimitIncrement: number
}

const DEFAULT_SETTINGS: WorkbenchSettings = {
  currency: 'usdc',
  requestInterval: 0,
  requestIntervalAsyncMode: 0,
  asyncMode: false,
  turboMode: false,
  turboFireIntervalMs: DEFAULT_TURBO_FIRE_INTERVAL_MS,
  turboMaxInFlight: DEFAULT_TURBO_MAX_IN_FLIGHT,
  clientSeed: '',
  maxFiatBetSize: 0,
  soundOnWin: false,
  soundOnLoss: false,
  forceRestartBetting: false,
  forceRestartDelaySeconds: 15,
  requestIntervalRateLimitIncrement: 10,
}

function migrateSettings(raw: Partial<WorkbenchSettings>): WorkbenchSettings {
  const merged: WorkbenchSettings = {
    ...DEFAULT_SETTINGS,
    ...raw,
  }
  if (merged.asyncMode && raw.turboMode === undefined) {
    merged.turboMode = true
    if (merged.turboFireIntervalMs === 0 && merged.requestIntervalAsyncMode > 0) {
      merged.turboFireIntervalMs = merged.requestIntervalAsyncMode
    }
  }
  if (merged.turboFireIntervalMs === 0) {
    merged.turboFireIntervalMs = DEFAULT_TURBO_FIRE_INTERVAL_MS
  }
  if (!Number.isFinite(merged.forceRestartDelaySeconds) || merged.forceRestartDelaySeconds <= 0) {
    merged.forceRestartDelaySeconds = DEFAULT_SETTINGS.forceRestartDelaySeconds
  }
  if (
    merged.requestIntervalRateLimitIncrement == null ||
    !Number.isFinite(merged.requestIntervalRateLimitIncrement) ||
    merged.requestIntervalRateLimitIncrement < 0
  ) {
    merged.requestIntervalRateLimitIncrement = DEFAULT_SETTINGS.requestIntervalRateLimitIncrement
  }
  const normalized = normalizeTurboSettings({
    fireIntervalMs: merged.turboFireIntervalMs,
    maxInFlight: merged.turboMaxInFlight,
  })
  merged.turboFireIntervalMs = normalized.fireIntervalMs
  merged.turboMaxInFlight = normalized.maxInFlight
  return merged
}

export function loadSelectedGame(): string {
  try {
    const v = localStorage.getItem(KEY_GAME)
    if (v) return v
  } catch {
    /* ignore */
  }
  return DEFAULT_ORIGINALS_GAME
}

export function saveSelectedGame(slug: string): void {
  try {
    localStorage.setItem(KEY_GAME, slug)
  } catch {
    /* ignore */
  }
}

export function loadBettingMode(): OriginalsBettingMode {
  try {
    const v = localStorage.getItem(KEY_MODE)
    // Legacy: Manual mode removed from UI
    if (v === 'automatic' || v === 'code' || v === 'dice-runner') {
      return v
    }
  } catch {
    /* ignore */
  }
  return 'automatic'
}

export function saveBettingMode(mode: OriginalsBettingMode): void {
  try {
    localStorage.setItem(KEY_MODE, mode)
  } catch {
    /* ignore */
  }
}

export function loadWorkbenchSettings(): WorkbenchSettings {
  try {
    const raw = localStorage.getItem(KEY_SETTINGS)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return migrateSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveWorkbenchSettings(settings: WorkbenchSettings): void {
  try {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings))
  } catch {
    /* ignore */
  }
}

const KEY_LAST_OPTIONS = 'originalsLastOptions'

/** Zuletzt eingestellte Werte je Spiel, damit sie nach dem Schließen nicht weg sind. */
export function loadLastOptions(slug: string): OriginalsWorkbenchOptions | null {
  try {
    const saved = JSON.parse(localStorage.getItem(`${KEY_LAST_OPTIONS}:${slug}`) ?? 'null')
    return saved && typeof saved === 'object' ? saved : null
  } catch {
    return null
  }
}

export function saveLastOptions(slug: string, options: OriginalsWorkbenchOptions): void {
  try {
    localStorage.setItem(`${KEY_LAST_OPTIONS}:${slug}`, JSON.stringify(options))
  } catch {
    /* ignore */
  }
}
