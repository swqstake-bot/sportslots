/**
 * Extra Bet (mod_bonus) kostet slot-spezifisch 3×, 5× oder 10× die Basiswette.
 * Für Statistik: Gesamteinsatz = Basis × diesen Faktor.
 */
export const EXTRA_BET_MULTIPLIER = 5
const HACKSAW_DEFAULT_MULTIPLIER = 3

/** Hacksaw: Standard ist 3×. Diese haben 5× (mod_bonus/mod_blue). */
const HACKSAW_5X_SLOTS = new Set([
  'hacksaw-chaos-crew-2',
  'hacksaw-chaos-crew-3',
  'hacksaw-2-wild-2-die',
  'hacksaw-six-six-six',
  'hacksaw-sixsixsix',
])

/** Slot-Overrides für andere Provider (z.B. 10×). Hacksaw nutzt HACKSAW_5X_SLOTS. */
export const SLOT_EXTRA_BET_MULTIPLIERS = {
  // Axis Frame / Luxury Chad Super Ante (HAR: mode ante2, 1c → 15c)
  'axisframegaming-luxury-chad': 15,
}

export function getExtraBetMultiplier(slotSlug) {
  if (!slotSlug) return EXTRA_BET_MULTIPLIER
  const override = SLOT_EXTRA_BET_MULTIPLIERS[slotSlug]
  if (override != null && override >= 1) return override
  const slug = String(slotSlug)
  if (slug.endsWith('-luxury-chad')) return 15
  if (slug.startsWith('playnetic-')) {
    return 1.5 // PowerBet: 10c Basis → 15c Gesamteinsatz
  }
  if (slug.startsWith('paperclip-')) {
    return 3 // Paperclip: Ante = Extra Bet = 3×
  }
  if (slug.startsWith('meta-gaming-') || slug.startsWith('metagaming-')) {
    // Meta Gaming extra chance: /wallet/play { mode: "ante", amount: base, currency } — 3× total
    return 3
  }
  if (slug.startsWith('bgaming-') || slug.startsWith('b-gaming-')) {
    // Softswiss Encore / buy_chance: +50% total bet (API still sends base bet + purchased_feature)
    return 1.5
  }
  if (slug.startsWith('hacksaw-')) {
    return HACKSAW_5X_SLOTS.has(slotSlug) ? 5 : HACKSAW_DEFAULT_MULTIPLIER
  }
  return EXTRA_BET_MULTIPLIER
}

export function getEffectiveBetAmount(baseBet, extraBet, slotSlug = null, session = null) {
  if (!extraBet) return baseBet
  // Provider meldet „kein Extra Bet“ (Stake Engine ohne Modus, BGaming ohne buy_chance) → es wird normal gespielt.
  if (session && session.supportsExtraBet === false) return baseBet
  const fromSession = Number(session?.extraBetMultiplier)
  if (Number.isFinite(fromSession) && fromSession > 0) return baseBet * fromSession
  const pid = String(session?.__catalogProviderId || session?.providerId || '').toLowerCase()
  if (pid === 'meta-gaming' || pid === 'metagaming') return baseBet * 3
  const mult = getExtraBetMultiplier(slotSlug)
  return baseBet * mult
}

export const BET_SCHEMA = { casino:{type:'text',required:true}, username:{type:'text',required:true}, game:{type:'text',required:true}, provider:{type:'text',required:true}, currency:{type:'text',required:true}, bet_size:{type:'numeric',required:true}, payout:{type:'numeric',required:true}, multiplier:{type:'numeric',required:true}, created_at:{type:'numeric',required:true}, fiat_currency:{type:'text',required:false}, fiat_bet_size:{type:'numeric',required:false}, fiat_payout:{type:'numeric',required:false}, casino_id_public:{type:'text',required:false}, casino_id_internal:{type:'text',required:false} }

