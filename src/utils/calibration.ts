/**
 * Calibration (pure): do slips at a given price win as often as Stake's odds imply?
 *
 * Works on the bet journal at slip level: expected wins = Σ 1/odds, actual wins = won slips.
 * Only plain won/lost slips count (no cash-outs, voids or Stake Shield slips, whose payout rules differ).
 * The ratio actual/expected is shrunk towards 1 with a few pseudo-wins so that small samples
 * do not swing it wildly.
 */
import { oddsBand, type BetJournalEntry } from './betJournal';

/** Pseudo expected wins added to both sides of the ratio (shrinks small samples towards 1). */
export const CALIBRATION_PRIOR_WINS = 10;
/** Settled slips a band needs before stake sizing trusts it. */
export const CALIBRATION_MIN_SLIPS = 30;

const BAND_ORDER = ['under 2', '2 – 5', '5 – 10', '10 – 25', '25 – 100', '100+'];

export interface CalibrationRow {
  band: string;
  /** Settled won/lost slips in the band. */
  slips: number;
  wins: number;
  /** Σ 1/odds over those slips (wins Stake's prices imply, margin included). */
  expectedWins: number;
  impliedHitPct: number;
  actualHitPct: number;
  /** actual / expected, shrunk towards 1. > 1 means slips win more often than the odds say. */
  ratio: number;
  /** True when the gap is larger than about two standard errors. */
  significant: boolean;
  /** True when the band has enough slips for stake sizing. */
  usable: boolean;
}

export function isCalibrationEntry(e: BetJournalEntry): boolean {
  return (e.result === 'won' || e.result === 'lost') && !e.shield && e.totalOdds > 1;
}

export function calibrationRows(entries: BetJournalEntry[]): CalibrationRow[] {
  const groups = new Map<string, { slips: number; wins: number; expected: number; variance: number }>();
  for (const e of entries) {
    if (!isCalibrationEntry(e)) continue;
    const band = oddsBand(e.totalOdds);
    const g = groups.get(band) ?? { slips: 0, wins: 0, expected: 0, variance: 0 };
    const p = 1 / e.totalOdds;
    g.slips += 1;
    g.expected += p;
    g.variance += p * (1 - p);
    if (e.result === 'won') g.wins += 1;
    groups.set(band, g);
  }
  const rows: CalibrationRow[] = [];
  for (const [band, g] of groups) {
    const ratio = (g.wins + CALIBRATION_PRIOR_WINS) / (g.expected + CALIBRATION_PRIOR_WINS);
    const se = Math.sqrt(g.variance);
    rows.push({
      band,
      slips: g.slips,
      wins: g.wins,
      expectedWins: g.expected,
      impliedHitPct: (g.expected / g.slips) * 100,
      actualHitPct: (g.wins / g.slips) * 100,
      ratio,
      significant: se > 0 && Math.abs(g.wins - g.expected) > 2 * se,
      usable: g.slips >= CALIBRATION_MIN_SLIPS,
    });
  }
  return rows.sort((a, b) => BAND_ORDER.indexOf(a.band) - BAND_ORDER.indexOf(b.band));
}

/** Calibration row for a slip price, or null when its band has too few slips. */
export function calibrationFor(rows: CalibrationRow[], odds: number): CalibrationRow | null {
  const band = oddsBand(odds);
  const row = rows.find((r) => r.band === band);
  return row && row.usable ? row : null;
}
