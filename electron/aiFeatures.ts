/**
 * AI feature definitions (main process only). The renderer sends data; which instructions,
 * answer schema, effort and length limit a feature uses is decided here.
 */

export type AiFeatureId = 'autobet-diagnose' | 'autobet-profile' | 'results-analyst';
export type AiEffort = 'low' | 'medium' | 'high';

export interface AiFeature {
  /** Task-specific instructions, appended to the shared rules. */
  task: string;
  /** JSON schema of the answer (structured output). */
  schema: Record<string, unknown>;
  effort: AiEffort;
  maxTokens: number;
  /** Upper bound for the JSON input the renderer may send (characters). */
  maxInputChars: number;
}

/** One proposed settings change. Values are strings; the app parses and checks them per field. */
const SETTINGS_CHANGE = {
  type: 'object',
  properties: {
    field: { type: 'string', description: 'Field key exactly as listed in the settings catalog, e.g. "minOdds" or "stakeShield.enabled".' },
    value: { type: 'string', description: 'New value as text: numbers like "1.5", booleans "true"/"false", one of the listed options, or text.' },
    reason: { type: 'string', description: 'One short sentence why.' },
  },
  required: ['field', 'value', 'reason'],
  additionalProperties: false,
} as const;

const CHANGES = { type: 'array', items: SETTINGS_CHANGE } as const;

export const SHARED_RULES = [
  'You are the analysis assistant inside swqbot, a desktop app one person uses for their own Stake.com sports betting account.',
  'You only advise. The app never lets you place bets or change settings yourself: the user reviews every suggestion and decides.',
  'Rules:',
  '- Be honest about uncertainty. Never promise wins and never call a bet or a setting safe or sure.',
  '- Sports betting loses money on average because of the bookmaker margin. Say so when it matters, without moralizing.',
  '- Base every statement on the data you get. The numbers are computed by the app: do not invent or recompute numbers that are not there.',
  '- With fewer than 30 settled slips in a group, say that the result may be noise.',
  '- Do not loosen loss limits (stop-loss, session or daily stake limit, max stake) or raise stakes unless the user asked for it. If you still propose it, say why in the reason.',
  '- Only use field keys from the settings catalog, and only values inside the listed ranges and options.',
  '- Keep the text short and concrete. Respond directly without preamble.',
].join('\n');

export const FEATURES: Record<AiFeatureId, AiFeature> = {
  'autobet-diagnose': {
    task: [
      'Task: AutoBet scanned Stake for bets and found nothing (or very little) to place. Explain why.',
      'You get the current AutoBet settings, the settings catalog, the counters of the last scan and the latest activity log lines.',
      'Rejection counters: status = fixture cancelled/suspended, kickoff = outside the date/time filter, odds = outcome odds outside min/max odds,',
      'marketStatus = market suspended/closed, outcomeStatus = outcome inactive, marketFilter = removed by include/exclude/outcome keyword filters, noMarkets = fixture had no usable market.',
      'Name the one to three most likely causes, heaviest first, and propose the smallest settings changes that would let AutoBet find bets.',
      'If the cause is outside the settings (for example no live games at this hour, or Stake errors in the log), say so and propose no change for it.',
    ].join('\n'),
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One or two sentences: the main reason.' },
        causes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              detail: { type: 'string' },
              weight: { type: 'string', enum: ['high', 'medium', 'low'] },
            },
            required: ['title', 'detail', 'weight'],
            additionalProperties: false,
          },
        },
        changes: CHANGES,
        notes: { type: 'string', description: 'Anything else worth knowing, or an empty string.' },
      },
      required: ['summary', 'causes', 'changes', 'notes'],
      additionalProperties: false,
    },
    effort: 'low',
    maxTokens: 8000,
    maxInputChars: 40_000,
  },
  'autobet-profile': {
    task: [
      'Task: turn the user\'s description of an AutoBet profile into settings changes.',
      'You get the description, the current settings, the settings catalog (keys, types, ranges, options) and the sports that Stake currently lists (slug and name).',
      'Change only what the description asks for, plus what is strictly needed for it to work (for example minLegs must not exceed maxLegs).',
      'For sportSlug use one of the listed slugs, "all" or "starting_soon".',
      'List every part of the description you could not map to a setting under unmapped, and every guess you made under assumptions.',
      'Suggest a short profile name.',
    ].join('\n'),
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One sentence: what the profile does.' },
        changes: CHANGES,
        unmapped: { type: 'array', items: { type: 'string' } },
        assumptions: { type: 'array', items: { type: 'string' } },
        profileName: { type: 'string' },
      },
      required: ['summary', 'changes', 'unmapped', 'assumptions', 'profileName'],
      additionalProperties: false,
    },
    effort: 'medium',
    maxTokens: 10000,
    maxInputChars: 40_000,
  },
  'results-analyst': {
    task: [
      'Task: analyse the user\'s settled sports bets and say what works, what does not, and what to change.',
      'You get totals, breakdowns (by strategy, profile, sport, legs, total odds band, shield, live/upcoming, source, weekday, hour), a calibration table',
      '(actual hit rate vs the hit rate implied by the odds per odds band), the last 7 days vs the period before, the best and worst slips, the current AutoBet settings, saved profiles and the settings catalog.',
      'Look for groups that clearly differ from the rest and say how big the sample is. Calibration ratio > 1 means more wins than the odds imply; it only counts when marked significant.',
      'Suggestions must follow from the data. Each suggestion may carry settings changes for the current AutoBet settings (profile = "") or name the saved profile it is about.',
      'If there are fewer than 100 settled slips, say clearly that the data is too thin for firm conclusions, and keep suggestions cautious.',
    ].join('\n'),
    schema: {
      type: 'object',
      properties: {
        headline: { type: 'string', description: 'One sentence: the most important finding.' },
        sections: {
          type: 'array',
          description: 'Use the sections "What works", "What does not work" and "Notable", each with short points.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              points: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'points'],
            additionalProperties: false,
          },
        },
        suggestions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              detail: { type: 'string' },
              profile: { type: 'string', description: 'Saved profile name this is about, or "" for the current settings.' },
              changes: CHANGES,
            },
            required: ['title', 'detail', 'profile', 'changes'],
            additionalProperties: false,
          },
        },
        dataQuality: { type: 'string', description: 'How reliable the analysis is, given the sample size.' },
      },
      required: ['headline', 'sections', 'suggestions', 'dataQuality'],
      additionalProperties: false,
    },
    effort: 'medium',
    maxTokens: 20000,
    maxInputChars: 120_000,
  },
};

export function isAiFeatureId(value: unknown): value is AiFeatureId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FEATURES, value);
}
