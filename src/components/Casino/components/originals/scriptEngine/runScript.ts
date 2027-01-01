/**
 * Script-Ausführung: Entweder Profil-JSON ausführen oder aus Script-Code Konfig extrahieren und als Profil laufen lassen.
 */

import { MIN_TURBO_FIRE_INTERVAL_MS } from '../engine/turboConfig'
import { runProfile } from '../profileRunner/runProfile'
import { loadWorkbenchSettings } from '../workbench/workbenchStorage'
import type { ScriptSessionStats } from './scriptSessionStats'
import { getT } from '../../../../../i18n/useT'

export interface ScriptRunCallbacks {
  onLog?: (msg: string) => void
  onBetPlaced?: (result: {
    iid?: string
    betId?: string | null
    payout?: number
    amount?: number
    error?: string
    game?: string
    betIndex?: number
    betSizeUsd?: number
    payoutUsd?: number
    roundProfitUsd?: number
    profitUsd?: number
    multi?: number
    b2bMulti?: number
  }) => void
  onBetShareId?: (betIndex: number, betId: string) => void
  onStats?: (stats: ScriptSessionStats) => void
  onStopped?: () => void
  onSeedReset?: (tierIndex: number, newBetSizeUsd: number) => void
}

/** Extrahiert aus Script-Variablen (game = 'keno', initialBetSize = 0.01, etc.). Pro Variable zählt die erste Übereinstimmung. */
export function extractConfigFromScript(source: string): Record<string, unknown> {
  // Auskommentierte Zeilen gelten nicht.
  const scriptText = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)(\/\/|--).*$/gm, '$1')
  const opts: Record<string, unknown> = {}
  const patterns: [RegExp, string][] = [
    [/game\s*=\s*['"]([^'"]+)['"]/, 'game'],
    [/initialBetSize\s*=\s*([\d.]+)/, 'initialBetSize'],
    [/betSize\s*=\s*([\d.]+)/, 'betSize'],
    [/risk\s*=\s*['"]([^'"]+)['"]/, 'risk'],
    [/divider\s*=\s*(\d+)/, 'divider'],
    [/stopOnProfit\s*=\s*([\d.]+)/, 'stopOnProfit'],
    [/stopOnLoss\s*=\s*([\d.]+)/, 'stopOnLoss'],
    [/stopOnTotalWagered\s*=\s*([\d.]+)/, 'stopOnTotalWagered'],
    [/onWin\s*=\s*['"]([^'"]+)['"]/, 'onWin'],
    [/onLoss\s*=\s*['"]([^'"]+)['"]/, 'onLoss'],
    [/b2bTakeProfitAfterWins\s*=\s*(\d+)/, 'b2bTakeProfitAfterWins'],
    [/b2bTakeProfitAtChainMultiplier\s*=\s*([\d.]+)/, 'b2bTakeProfitAtChainMultiplier'],
    [/b2bTakeProfitChainProfitPct\s*=\s*([\d.]+)/, 'b2bTakeProfitChainProfitPct'],
    [/b2bTakeProfitChainProfitUsd\s*=\s*([\d.]+)/, 'b2bTakeProfitChainProfitUsd'],
    [/b2bEscalateBaseEveryTakeProfits\s*=\s*(\d+)/, 'b2bEscalateBaseEveryTakeProfits'],
    [/b2bEscalateBasePct\s*=\s*([\d.]+)/, 'b2bEscalateBasePct'],
    [/b2bMaxBaseBetUsd\s*=\s*([\d.]+)/, 'b2bMaxBaseBetUsd'],
    [/b2bSmartTakeProfitAtMulti\s*=\s*([\d.]+)/, 'b2bSmartTakeProfitAtMulti'],
    [/b2bSmartTakeProfitAtChainProfitUsd\s*=\s*([\d.]+)/, 'b2bSmartTakeProfitAtChainProfitUsd'],
    [/b2bSmartTakeProfitAtChainProfitPctOfBase\s*=\s*([\d.]+)/, 'b2bSmartTakeProfitAtChainProfitPctOfBase'],
    [/b2bSmartTakeProfitPeelPct\s*=\s*([\d.]+)/, 'b2bSmartTakeProfitPeelPct'],
    [/b2bSmartTakeProfitAtPct\s*=\s*([\d.]+)/, 'b2bSmartTakeProfitAtPct'],
    [/targetMultiplierFrom\s*=\s*([\d.]+)/, 'targetMultiplierFrom'],
    [/targetMultiplierTo\s*=\s*([\d.]+)/, 'targetMultiplierTo'],
    [/targetMultiplierSample\s*=\s*['"]([^'"]+)['"]/, 'targetMultiplierSample'],
    [/targetSelectionMode\s*=\s*['"]([^'"]+)['"]/, 'targetSelectionMode'],
    [/targetMultiplier\s*=\s*([\d.]+)/, 'targetMultiplier'],
    [/randomNumbersFrom\s*=\s*(\d+)/, 'randomNumbersFrom'],
    [/randomNumbersTo\s*=\s*(\d+)/, 'randomNumbersTo'],
    [/heatmapRange\s*=\s*(\d+)/, 'heatmapRange'],
    [/kenoHeatmapPrerollBets\s*=\s*(\d+)/, 'kenoHeatmapPrerollBets'],
    [/kenoHeatmapAttackBets\s*=\s*(\d+)/, 'kenoHeatmapAttackBets'],
    [/kenoHeatmapPrerollBetSize\s*=\s*([\d.]+)/, 'kenoHeatmapPrerollBetSize'],
    [/kenoHeatmapAttackBetSize\s*=\s*([\d.]+)/, 'kenoHeatmapAttackBetSize'],
    [/kenoHeatmapPickCount\s*=\s*(\d+)/, 'kenoHeatmapPickCount'],
    [/seedChangeAfterRolls\s*=\s*(\d+)/, 'seedChangeAfterRolls'],
    [/increaseBetAfterSeedReset\s*=\s*([\d.]+)/, 'increaseBetAfterSeedReset'],
    [/mines\s*=\s*(\d+)/, 'mines'],
    [/diamonds\s*=\s*(\d+)/, 'diamonds'],
    [/baccaratMode\s*=\s*['"]([^'"]+)['"]/, 'baccaratMode'],
    [/requestInterval\s*=\s*(\d+)/, 'requestInterval'],
  ]
  const boolPatterns: [RegExp, string][] = [
    [/b2bRotateSeedOnTakeProfit\s*=\s*true/i, 'b2bRotateSeedOnTakeProfit'],
    [/resetSeedOnLoss\s*=\s*true/i, 'resetSeedOnLoss'],
    [/isSeedChangeAfterRolls\s*=\s*true/i, 'isSeedChangeAfterRolls'],
    [/kenoHeatmapCycleEnabled\s*=\s*true/i, 'kenoHeatmapCycleEnabled'],
    [/isKenoHeatmapCycle\s*=\s*true/i, 'kenoHeatmapCycleEnabled'],
  ]
  for (const [re, key] of patterns) {
    const m = scriptText.match(re)
    if (m) {
      if (
        key === 'game' ||
        key === 'risk' ||
        key === 'onWin' ||
        key === 'onLoss' ||
        key === 'targetMultiplierSample' ||
        key === 'targetSelectionMode' ||
        key === 'baccaratMode'
      ) {
        opts[key] = m[1]
      } else opts[key] = Number(m[1])
    }
  }
  for (const [re, key] of boolPatterns) {
    if (re.test(scriptText)) opts[key] = true
  }
  if (/seedChangeAfterRolls\s*=\s*(\d+)/.test(scriptText) && opts.seedChangeAfterRolls) {
    opts.isSeedChangeAfterRolls = true
  }
  if (opts.divider && !opts.initialBetSize) {
    opts.initialBetSize = 100 / Number(opts.divider)
  }
  if (opts.initialBetSize != null && opts.betSize == null) {
    opts.betSize = opts.initialBetSize
  }
  if (!opts.onLoss) opts.onLoss = 'reset'
  // Limbo/Dice Scripts mit From/To → Random-Mode (sonst bleibt static targetMultiplier=2).
  if (
    opts.targetMultiplierFrom != null &&
    opts.targetMultiplierTo != null &&
    !opts.targetSelectionMode
  ) {
    opts.targetSelectionMode = 'random'
  }
  const smartAtPct = opts.b2bSmartTakeProfitAtPct as number | undefined
  if (smartAtPct != null && smartAtPct > 0 && !opts.b2bSmartTakeProfitAtMulti) {
    opts.b2bSmartTakeProfitAtMulti = smartAtPct >= 10 ? smartAtPct / 100 : smartAtPct
  }
  delete opts.b2bSmartTakeProfitAtPct
  if (typeof opts.b2bSmartTakeProfitAtMulti === 'number' && opts.b2bSmartTakeProfitAtMulti >= 10) {
    opts.b2bSmartTakeProfitAtMulti = opts.b2bSmartTakeProfitAtMulti / 100
  }
  return opts
}

/** Fehlende Profil-Felder aus Script/JSON ergänzen (B2B-Keno). */
export function normalizeProfileOptions(options: Record<string, unknown>): Record<string, unknown> {
  const o = { ...options }
  if (o.initialBetSize != null && o.betSize == null) o.betSize = o.initialBetSize
  if (!o.onLoss) o.onLoss = 'reset'
  if (
    o.targetMultiplierFrom != null &&
    o.targetMultiplierTo != null &&
    !o.targetSelectionMode
  ) {
    o.targetSelectionMode = 'random'
  }
  if (String(o.game || '').toLowerCase() === 'keno' && !o.onWin) o.onWin = 'b2b'
  const smartAtPct = o.b2bSmartTakeProfitAtPct as number | undefined
  if (smartAtPct != null && smartAtPct > 0 && !o.b2bSmartTakeProfitAtMulti) {
    o.b2bSmartTakeProfitAtMulti = smartAtPct >= 10 ? smartAtPct / 100 : smartAtPct
  }
  if (typeof o.b2bSmartTakeProfitAtMulti === 'number' && o.b2bSmartTakeProfitAtMulti >= 10) {
    o.b2bSmartTakeProfitAtMulti = o.b2bSmartTakeProfitAtMulti / 100
  }
  const chainPct = o.b2bSmartTakeProfitAtChainProfitPctOfBase as number | undefined
  if (typeof chainPct === 'number' && chainPct > 0 && chainPct < 10) {
    o.b2bSmartTakeProfitAtChainProfitPctOfBase = chainPct * 100
  }
  delete o.b2bSmartTakeProfitAtPct
  return o
}

/** Same floor as Originals turbo (70ms / ~14/s). */
export const CODE_MODE_MIN_INTERVAL_MS = MIN_TURBO_FIRE_INTERVAL_MS
/** Code Mode default — 110ms start-to-start (~9/s). */
export const CODE_MODE_DEFAULT_INTERVAL_MS = 110
/** Stronger than workbench default 10ms so one 429 actually backs off. */
export const CODE_MODE_DEFAULT_BUMP_MS = 40

function resolveCodeModeIntervalMs(explicit: unknown): number {
  const x = Number(explicit)
  const chosen = Number.isFinite(x) && x > 0 ? x : CODE_MODE_DEFAULT_INTERVAL_MS
  return Math.max(CODE_MODE_MIN_INTERVAL_MS, chosen)
}

/**
 * Code Mode: 110ms start-to-start by default, + stronger 429 backoff.
 * Does not inherit Automatic's requestInterval (that default is 0).
 */
function withCodeModePacing(options: Record<string, unknown>): Record<string, unknown> {
  if (options._workbench === true) return options
  if (options._codeModePacing === true && options._workbenchSettings && typeof options._workbenchSettings === 'object') {
    return options
  }
  try {
    const wb = loadWorkbenchSettings()
    const rawBump = wb.requestIntervalRateLimitIncrement
    const bump = Math.max(
      CODE_MODE_DEFAULT_BUMP_MS,
      rawBump == null || !Number.isFinite(Number(rawBump)) ? 0 : Math.max(0, Number(rawBump))
    )
    const interval = resolveCodeModeIntervalMs(options.requestInterval)
    const maxFiat = Number(options.maxFiatBetSize)
    return {
      ...options,
      requestInterval: interval,
      _codeModePacing: true,
      _workbenchSettings: {
        requestInterval: interval,
        requestIntervalRateLimitIncrement: bump,
        ...(Number.isFinite(maxFiat) && maxFiat > 0 ? { maxFiatBetSize: maxFiat } : {}),
      },
    }
  } catch {
    return {
      ...options,
      requestInterval: CODE_MODE_DEFAULT_INTERVAL_MS,
      _codeModePacing: true,
      _workbenchSettings: {
        requestInterval: CODE_MODE_DEFAULT_INTERVAL_MS,
        requestIntervalRateLimitIncrement: CODE_MODE_DEFAULT_BUMP_MS,
      },
    }
  }
}

export type CodeModePaceDefaults = {
  requestInterval?: number
}

function applyCodeModeDefaults(
  options: Record<string, unknown>,
  defaults?: CodeModePaceDefaults
): Record<string, unknown> {
  const n = Number(options.requestInterval)
  if (Number.isFinite(n) && n > 0) return options
  const fallback = Number(defaults?.requestInterval)
  if (Number.isFinite(fallback) && fallback > 0) {
    return { ...options, requestInterval: fallback }
  }
  return { ...options, requestInterval: CODE_MODE_DEFAULT_INTERVAL_MS }
}

/**
 * Führt ein Profil (options-Objekt) aus. Gibt eine Stop-Funktion zurück.
 * Einsatz in options (initialBetSize/betSize) = USD; usdRates wird zur Umrechnung in die gewählte Währung genutzt.
 */
export function runProfileSession(
  options: Record<string, unknown>,
  currency: string,
  callbacks: ScriptRunCallbacks,
  usdRates?: Record<string, number>,
  accessToken?: string,
  defaults?: CodeModePaceDefaults
): () => void {
  const signal = { cancelled: false, paused: false }
  runProfile(
    withCodeModePacing(applyCodeModeDefaults(normalizeProfileOptions(options), defaults)),
    currency,
    callbacks,
    signal,
    usdRates,
    accessToken
  ).finally(() => callbacks.onStopped?.())
  return () => {
    signal.cancelled = true
  }
}

/**
 * Parst Profil-JSON ({ name, options }) und startet Session. Einsatz = USD (mit usdRates umgerechnet).
 */
export function runProfileJson(
  jsonText: string,
  currency: string,
  callbacks: ScriptRunCallbacks,
  usdRates?: Record<string, number>,
  accessToken?: string,
  defaults?: CodeModePaceDefaults
): (() => void) | null {
  try {
    const data = JSON.parse(jsonText) as { options?: Record<string, unknown> }
    const options = data?.options ?? data
    if (!options || typeof options !== 'object') return null
    return runProfileSession(options as Record<string, unknown>, currency, callbacks, usdRates, accessToken, defaults)
  } catch {
    callbacks.onLog?.(getT()('Das Profil ist kein gültiges JSON.', 'The profile is not valid JSON.'))
    return null
  }
}

/**
 * Versucht aus Script-Text Konfig zu extrahieren und als Profil zu starten. Einsatz = USD (mit usdRates umgerechnet).
 */
export function runScriptAsProfile(
  scriptText: string,
  currency: string,
  callbacks: ScriptRunCallbacks,
  usdRates?: Record<string, number>,
  accessToken?: string,
  defaults?: CodeModePaceDefaults
): (() => void) | null {
  const options = extractConfigFromScript(scriptText)
  if (!options.game) {
    callbacks.onLog?.(getT()('Im Skript fehlt die Zeile game=.', 'The script has no game= line.'))
    return null
  }
  if (!options.initialBetSize && !options.betSize) options.initialBetSize = 0.01
  return runProfileSession(normalizeProfileOptions(options), currency, callbacks, usdRates, accessToken, defaults)
}
