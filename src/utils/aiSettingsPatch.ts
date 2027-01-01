/**
 * Which AutoBet settings the AI may propose changes for, and how proposals are checked before the user applies them.
 * The AI returns { field, value (text), reason }; nothing is applied without the user's click.
 */
import type { AutoBetSettings } from '../store/autoBetStore';
import { getT } from '../i18n/useT';
import { AUTO_BET_UI_STRATEGIES, STRATEGY_DESCRIPTIONS } from './autoBetStrategy';

export type FieldKind = 'number' | 'integer' | 'boolean' | 'enum' | 'text' | 'date';

export interface FieldSpec {
  key: string;
  kind: FieldKind;
  label: string;
  help: string;
  min?: number;
  max?: number;
  options?: string[];
  /** How a change can raise risk: 'limit' = loss/stake limit where 0 means off; 'stake' = higher means bigger bets; 'flag' = turning it on means more or real betting. */
  risk?: 'limit' | 'stake' | 'count' | 'flag-on' | 'flag-off';
}

export const AI_SETTINGS_FIELDS: FieldSpec[] = [
  {
    key: 'strategy',
    kind: 'enum',
    label: 'Strategy',
    options: [...AUTO_BET_UI_STRATEGIES],
    help: Object.entries(STRATEGY_DESCRIPTIONS).map(([k, v]) => `${k}: ${v}`).join(' '),
  },
  { key: 'gameType', kind: 'enum', label: 'Game type', options: ['upcoming', 'live', 'all'], help: 'Which fixtures to scan.' },
  { key: 'sportSlug', kind: 'text', label: 'Sport', help: 'Sport slug from the sports list, "all" (top 5 sports) or "starting_soon".' },
  { key: 'minOdds', kind: 'number', label: 'Min odds per leg', min: 1.01, max: 1000, help: 'Lowest decimal odds a leg may have.' },
  { key: 'maxOdds', kind: 'number', label: 'Max odds per leg', min: 1.01, max: 1000, help: 'Highest decimal odds a leg may have.' },
  { key: 'minLegs', kind: 'integer', label: 'Min legs', min: 1, max: 20, help: 'Fewest legs per slip.' },
  { key: 'maxLegs', kind: 'integer', label: 'Max legs', min: 1, max: 20, help: 'Most legs per slip.' },
  { key: 'stakeMode', kind: 'enum', label: 'Stake sizing', options: ['fixed', 'balancePct', 'kelly'], help: 'fixed = amount per slip; balancePct = % of balance; kelly = fractional Kelly from own calibration (needs 30+ settled slips per odds band).' },
  { key: 'amount', kind: 'number', label: 'Stake per bet (USD)', min: 0.00000001, max: 100000, risk: 'stake', help: 'Fixed stake in USD (fallback stake for kelly).' },
  { key: 'stakeBalancePct', kind: 'number', label: '% of balance per slip', min: 0, max: 100, risk: 'stake', help: 'Used with stakeMode balancePct.' },
  { key: 'kellyFraction', kind: 'number', label: 'Kelly share', min: 0, max: 1, risk: 'stake', help: 'Share of the full Kelly stake, e.g. 0.25 = quarter Kelly.' },
  { key: 'stakeMinUsd', kind: 'number', label: 'Min stake (USD)', min: 0, max: 100000, help: 'Lower bound for balancePct and kelly; 0 = skip slips without edge.' },
  { key: 'stakeMaxUsd', kind: 'number', label: 'Max stake (USD)', min: 0, max: 100000, risk: 'limit', help: 'Upper bound for balancePct and kelly; 0 = no cap.' },
  { key: 'numberOfBets', kind: 'integer', label: 'Bets to place', min: 1, max: 1000, risk: 'count', help: 'AutoBet stops after this many slips (unless fill-up is on).' },
  { key: 'fillUp', kind: 'boolean', label: 'Fill-up', risk: 'flag-on', help: 'Keep filling up to the active-bet limit and re-check every 3 minutes; ignores the bet count.' },
  { key: 'ignoreLiveGames', kind: 'boolean', label: 'Ignore live', help: 'Scan upcoming fixtures only.' },
  { key: 'onlyToday', kind: 'boolean', label: 'Only today', help: 'Only fixtures that start today (local time).' },
  { key: 'maxKickoffDate', kind: 'date', label: 'Until date', help: 'Latest kickoff date YYYY-MM-DD (local); empty = no limit. Ignored when onlyToday is on.' },
  { key: 'eventFilter', kind: 'text', label: 'Event keyword filter', help: 'Comma-separated; fixture or tournament name must contain one; empty = all.' },
  { key: 'marketIncludeKeywords', kind: 'text', label: 'Market include keywords', help: 'Comma-separated; market/outcome text must contain one; empty = all markets.' },
  { key: 'marketExcludeKeywords', kind: 'text', label: 'Market exclude keywords', help: 'Comma-separated; skip markets containing any of them.' },
  { key: 'outcomeIncludeKeywords', kind: 'text', label: 'Outcome include keywords', help: 'Comma-separated; outcome name must contain one (e.g. over, under); empty = all.' },
  { key: 'oddsChange', kind: 'enum', label: 'Odds changes', options: ['any', 'none'], help: 'any = accept moved odds when placing; none = reject if odds moved.' },
  { key: 'maxSlipsPerOutcome', kind: 'integer', label: 'Max slips per outcome', min: 0, max: 1000, risk: 'limit', help: 'How many open slips may share one outcome; 0 = no cap.' },
  { key: 'stopLossUsd', kind: 'number', label: 'Stop-loss (USD)', min: 0, max: 1000000, risk: 'limit', help: 'Stop when the session result is −X USD; 0 = off.' },
  { key: 'takeProfitUsd', kind: 'number', label: 'Take-profit (USD)', min: 0, max: 1000000, help: 'Stop when the session result is +X USD; 0 = off.' },
  { key: 'sessionMaxInvestUsd', kind: 'number', label: 'Max stake per session (USD)', min: 0, max: 1000000, risk: 'limit', help: '0 = off.' },
  { key: 'dailyStakeLimitUsd', kind: 'number', label: 'Max stake per day (USD)', min: 0, max: 1000000, risk: 'limit', help: '0 = off.' },
  { key: 'dryRun', kind: 'boolean', label: 'Dry run', risk: 'flag-off', help: 'true = build and log slips but place nothing.' },
  { key: 'scanLimit', kind: 'integer', label: 'Scan limit', min: 10, max: 9999, help: 'Fixtures per sport and scan.' },
  { key: 'stakeShield.enabled', kind: 'boolean', label: 'Stake Shield', help: 'Insure slips with Stake Shield (upcoming only, lowers the odds).' },
  { key: 'stakeShield.legsThatCanLose', kind: 'integer', label: 'Shield protection legs', min: 1, max: 5, help: 'Legs that may lose with the shield.' },
  { key: 'stakeShield.strictMode', kind: 'boolean', label: 'Shield strict mode', help: 'Skip the slip when no shield is offered.' },
];

const GERMAN: Record<string, string> = {
  strategy: 'Strategie', gameType: 'Zeitpunkt', sportSlug: 'Sportart', minOdds: 'Quote ab', maxOdds: 'Quote bis', minLegs: 'Tipps ab', maxLegs: 'Tipps bis',
  stakeMode: 'Höhe des Einsatzes', amount: 'Einsatz je Schein in $', stakeBalancePct: 'Anteil am Guthaben in %', kellyFraction: 'Anteil der Kelly-Formel', stakeMinUsd: 'Einsatz mindestens in $', stakeMaxUsd: 'Einsatz höchstens in $',
  numberOfBets: 'Anzahl Scheine', fillUp: 'Immer auffüllen', ignoreLiveGames: 'Laufende Spiele auslassen', onlyToday: 'Nur heute', maxKickoffDate: 'Anstoß spätestens am', eventFilter: 'Nur mit diesen Namen',
  marketIncludeKeywords: 'Markt muss enthalten', marketExcludeKeywords: 'Markt darf nicht enthalten', outcomeIncludeKeywords: 'Tipp muss enthalten', oddsChange: 'Geänderte Quoten', maxSlipsPerOutcome: 'Scheine je Tipp',
  stopLossUsd: 'Stoppen bei Verlust in $', takeProfitUsd: 'Stoppen bei Gewinn in $', sessionMaxInvestUsd: 'Einsatz je Sitzung in $', dailyStakeLimitUsd: 'Einsatz je Tag in $', dryRun: 'Nur üben', scanLimit: 'Spiele je Suchlauf',
  'stakeShield.enabled': 'Stake Shield', 'stakeShield.legsThatCanLose': 'Tipps dürfen verlieren', 'stakeShield.strictMode': 'Ohne Shield gar nicht setzen',
};

const fieldText = (spec: FieldSpec): string => getT()(GERMAN[spec.key] ?? spec.label, spec.label);

const SPEC_BY_KEY = new Map(AI_SETTINGS_FIELDS.map((f) => [f.key, f]));

export type PatchValue = string | number | boolean;

export function readField(settings: AutoBetSettings, key: string): PatchValue | undefined {
  if (key.startsWith('stakeShield.')) {
    const sub = key.slice('stakeShield.'.length) as keyof AutoBetSettings['stakeShield'];
    return settings.stakeShield?.[sub];
  }
  return (settings as unknown as Record<string, PatchValue | undefined>)[key];
}

/** Current settings as { key: value } for the whitelisted fields only (what the AI gets to see). */
export function settingsForAi(settings: AutoBetSettings): Record<string, PatchValue | undefined> {
  return Object.fromEntries(AI_SETTINGS_FIELDS.map((f) => [f.key, readField(settings, f.key)]));
}

/** Catalog the AI gets: key, type, range/options and a short explanation. */
export function settingsCatalog(): Array<Record<string, unknown>> {
  return AI_SETTINGS_FIELDS.map((f) => ({
    key: f.key,
    type: f.kind,
    ...(f.options ? { options: f.options } : {}),
    ...(f.min != null ? { min: f.min } : {}),
    ...(f.max != null ? { max: f.max } : {}),
    help: f.help,
  }));
}

export interface ProposedChange {
  field: string;
  value: string;
  reason: string;
}

export interface CheckedChange {
  field: string;
  label: string;
  before: PatchValue | undefined;
  after: PatchValue | undefined;
  reason: string;
  /** False = unknown field or value that cannot be used; shown but never applied. */
  valid: boolean;
  problem?: string;
  /** True = loosens a limit, raises stakes or switches to (more) real betting. Shown red, unchecked by default. */
  risky: boolean;
  riskNote?: string;
  /** Value equals the current one → nothing to do. */
  unchanged: boolean;
}

const t = (de: string, en: string) => getT()(de, en);

function parseValue(spec: FieldSpec, raw: string, sportSlugs?: string[]): { value?: PatchValue; problem?: string } {
  const text = String(raw ?? '').trim();
  switch (spec.kind) {
    case 'number':
    case 'integer': {
      const n = Number(text.replace(',', '.'));
      if (!Number.isFinite(n)) return { problem: t(`„${text}“ ist keine Zahl`, `"${text}" is not a number`) };
      const v = spec.kind === 'integer' ? Math.round(n) : n;
      if (spec.min != null && v < spec.min) return { problem: t(`unter dem Minimum ${spec.min}`, `below the minimum ${spec.min}`) };
      if (spec.max != null && v > spec.max) return { problem: t(`über dem Maximum ${spec.max}`, `above the maximum ${spec.max}`) };
      return { value: v };
    }
    case 'boolean': {
      const word = text.toLowerCase();
      if (['true', 'on', 'yes', '1'].includes(word)) return { value: true };
      if (['false', 'off', 'no', '0'].includes(word)) return { value: false };
      return { problem: t(`„${text}“ ist weder an noch aus`, `"${text}" is not true/false`) };
    }
    case 'enum': {
      const match = spec.options?.find((o) => o.toLowerCase() === text.toLowerCase());
      return match ? { value: match } : { problem: t(`„${text}“ gibt es nicht`, `"${text}" is not one of ${spec.options?.join(', ')}`) };
    }
    case 'date': {
      if (text === '') return { value: '' };
      return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) ? { value: text } : { problem: t(`„${text}“ ist kein Datum`, `"${text}" is not a date (YYYY-MM-DD)`) };
    }
    case 'text': {
      if (text.length > 300) return { problem: t('Text zu lang', 'text too long') };
      if (spec.key === 'sportSlug') {
        const known = ['all', 'starting_soon', ...(sportSlugs || [])];
        if (!text) return { problem: t('Sportart fehlt', 'empty sport') };
        if (sportSlugs && sportSlugs.length && !known.includes(text)) return { problem: t(`Sportart „${text}“ gibt es nicht`, `unknown sport "${text}"`) };
      }
      return { value: text };
    }
  }
}

function riskOf(spec: FieldSpec, before: PatchValue | undefined, after: PatchValue): string | undefined {
  switch (spec.risk) {
    case 'limit': {
      const b = Number(before) || 0;
      const a = Number(after) || 0;
      if (b > 0 && a === 0) return t('Schaltet diese Grenze ab', 'Turns this limit off');
      if (b > 0 && a > b) return t('Lockert diese Grenze', 'Loosens this limit');
      return undefined;
    }
    case 'stake': {
      const b = Number(before) || 0;
      const a = Number(after) || 0;
      return a > b ? t('Erhöht den Einsatz', 'Raises the stake') : undefined;
    }
    case 'count':
      return (Number(after) || 0) > (Number(before) || 0) ? t('Setzt mehr Scheine', 'Places more bets') : undefined;
    case 'flag-on':
      return after === true && before !== true ? t('Setzt mehr Scheine', 'Places more bets') : undefined;
    case 'flag-off':
      return after === false && before === true ? t('Beendet die Übung, es werden echte Wetten gesetzt', 'Ends practice: real bets get placed') : undefined;
    default:
      return undefined;
  }
}

/** Checks every proposed change against the catalog and the current settings. Later duplicates of a field win. */
export function checkChanges(
  changes: ProposedChange[] | undefined,
  settings: AutoBetSettings,
  options: { sportSlugs?: string[] } = {}
): CheckedChange[] {
  const byField = new Map<string, ProposedChange>();
  for (const c of changes || []) {
    if (c && typeof c.field === 'string') byField.set(c.field.trim(), c);
  }
  const out: CheckedChange[] = [];
  for (const [field, c] of byField) {
    const spec = SPEC_BY_KEY.get(field);
    if (!spec) {
      out.push({ field, label: field, before: undefined, after: undefined, reason: c.reason || '', valid: false, problem: t('diese Einstellung darf die KI nicht ändern', 'not a setting the AI may change'), risky: false, unchanged: false });
      continue;
    }
    const before = readField(settings, field);
    const parsed = parseValue(spec, c.value, options.sportSlugs);
    if (parsed.value === undefined) {
      out.push({ field, label: fieldText(spec), before, after: undefined, reason: c.reason || '', valid: false, problem: parsed.problem, risky: false, unchanged: false });
      continue;
    }
    const riskNote = riskOf(spec, before, parsed.value);
    out.push({
      field,
      label: fieldText(spec),
      before,
      after: parsed.value,
      reason: c.reason || '',
      valid: true,
      risky: Boolean(riskNote),
      riskNote,
      unchanged: before === parsed.value,
    });
  }
  return out;
}

/** Settings update for the selected (valid, changed) entries, ready for updateSettings(). Keeps min ≤ max. */
export function buildSettingsUpdate(checked: CheckedChange[], settings: AutoBetSettings): Partial<AutoBetSettings> {
  const update: Record<string, unknown> = {};
  let shield: AutoBetSettings['stakeShield'] | null = null;
  for (const c of checked) {
    if (!c.valid || c.unchanged || c.after === undefined) continue;
    if (c.field.startsWith('stakeShield.')) {
      shield = shield || { ...settings.stakeShield };
      (shield as unknown as Record<string, PatchValue>)[c.field.slice('stakeShield.'.length)] = c.after;
    } else {
      update[c.field] = c.after;
    }
  }
  if (shield) update.stakeShield = shield;
  const minOdds = Number(update.minOdds ?? settings.minOdds);
  const maxOdds = Number(update.maxOdds ?? settings.maxOdds);
  if (minOdds > maxOdds) {
    update.minOdds = maxOdds;
    update.maxOdds = minOdds;
  }
  const minLegs = Number(update.minLegs ?? settings.minLegs);
  const maxLegs = Number(update.maxLegs ?? settings.maxLegs);
  if (minLegs > maxLegs) {
    update.minLegs = maxLegs;
    update.maxLegs = minLegs;
  }
  if (update.maxKickoffDate) update.onlyToday = false;
  return update as Partial<AutoBetSettings>;
}

export function formatPatchValue(v: PatchValue | undefined): string {
  if (v === undefined) return '—';
  if (v === '') return t('leer', 'empty');
  if (typeof v === 'boolean') return v ? t('an', 'on') : t('aus', 'off');
  return String(v);
}
