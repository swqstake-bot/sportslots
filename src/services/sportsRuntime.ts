import { StakeApi } from '../api/client'
import { Queries } from '../api/queries'
import { createEventEnvelope, generateCorrelationId } from '../utils/eventEnvelope'
import { publishRealtimeEvent } from './realtimeBus'
import { getT } from '../i18n/useT'

export type SportsRuntimeState = 'idle' | 'placing' | 'placed' | 'failed'
export type SportsErrorCode = 'validation' | 'auth' | 'rate-limit' | 'transient' | 'unknown'

export interface PlaceSportBetInput {
  amount: number
  currency: string
  outcomeIds: string[]
  betType?: string
  oddsChange?: string
  identifier?: string
  stakeShieldEnabled?: boolean
  stakeShieldProtectionLevel?: number
  stakeShieldOfferOdds?: number
}

export interface SportsRuntimeError extends Error {
  code: SportsErrorCode
  retryable: boolean
  userMessage: string
  correlationId: string
}

export interface PlaceSportBetResult {
  bet: any | null
  correlationId: string
  state: SportsRuntimeState
}

function classifySportsError(err: unknown): { code: SportsErrorCode; retryable: boolean; userMessage: string } {
  const t = getT()
  const raw = String((err as any)?.message || err || '').slice(0, 200)
  const msg = raw.toLowerCase()
  if (msg.includes('stake amount') || msg.includes('valid') || msg.includes('ungültig')) {
    return { code: 'validation', retryable: false, userMessage: t(`Stake lehnt Einsatz oder Auswahl ab: ${raw}`, `Stake rejects the stake or the selection: ${raw}`) }
  }
  if (msg.includes('token') || msg.includes('auth') || msg.includes('session')) {
    return { code: 'auth', retryable: false, userMessage: t('Die Anmeldung bei Stake ist abgelaufen.', 'The Stake login has expired.') }
  }
  if (msg.includes('429') || msg.includes('too many') || msg.includes('rate')) {
    return { code: 'rate-limit', retryable: true, userMessage: t('Stake meldet zu viele Anfragen.', 'Stake reports too many requests.') }
  }
  if (msg.includes('network') || msg.includes('timeout') || msg.includes('fetch')) {
    // Nicht wiederholen: Die Wette kann angekommen sein, obwohl die Antwort fehlt.
    return { code: 'transient', retryable: false, userMessage: t('Keine Antwort von Stake. Sieh bei den Wettscheinen nach, ob die Wette angekommen ist.', 'No answer from Stake. Check the bet slips to see whether the bet arrived.') }
  }
  return { code: 'unknown', retryable: false, userMessage: raw || t('Stake hat die Wette nicht angenommen.', 'Stake did not accept the bet.') }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizePlaceResponse(response: any) {
  return response?.data?.sportBet || response?.data?.createSportBet || null
}

export async function placeSportBetWithPolicy(input: PlaceSportBetInput, options?: { maxAttempts?: number; correlationId?: string }): Promise<PlaceSportBetResult> {
  const correlationId = options?.correlationId || generateCorrelationId('sports-bet')
  const maxAttempts = Math.max(1, Number(options?.maxAttempts || 2))
  let state: SportsRuntimeState = 'idle'
  let lastError: any = null

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    state = 'placing'
    try {
      const variables = {
        ...input,
        betType: input.betType || 'sports',
        oddsChange: input.oddsChange || 'any',
      }
      const response = await StakeApi.query(Queries.PlaceSportBet, variables)
      const bet = normalizePlaceResponse(response)
      if (!bet) {
        throw new Error(response?.errors?.[0]?.message || 'No bet returned')
      }
      state = 'placed'
      const envelope = createEventEnvelope('sports.placeBet.success', {
        correlationId,
        attempt,
        betId: bet?.id || null,
        amount: input.amount,
        currency: input.currency,
      }, correlationId)
      publishRealtimeEvent('sports.placeBet.success', envelope.payload, correlationId)
      return { bet, correlationId, state }
    } catch (err) {
      lastError = err
      const mapped = classifySportsError(err)
      const envelope = createEventEnvelope('sports.placeBet.error', {
        correlationId,
        attempt,
        code: mapped.code,
        retryable: mapped.retryable,
        rawMessage: String((err as any)?.message || err || ''),
      }, correlationId)
      publishRealtimeEvent('sports.placeBet.error', envelope.payload, correlationId)
      if (!mapped.retryable || attempt >= maxAttempts) {
        state = 'failed'
        const out = new Error(mapped.userMessage) as SportsRuntimeError
        out.code = mapped.code
        out.retryable = mapped.retryable
        out.userMessage = mapped.userMessage
        out.correlationId = correlationId
        throw out
      }
      await sleep(250 * attempt)
    }
  }

  state = 'failed'
  const mapped = classifySportsError(lastError)
  const out = new Error(mapped.userMessage) as SportsRuntimeError
  out.code = mapped.code
  out.retryable = mapped.retryable
  out.userMessage = mapped.userMessage
  out.correlationId = correlationId
  throw out
}

