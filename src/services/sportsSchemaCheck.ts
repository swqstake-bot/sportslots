import { StakeApi } from '../api/client';
import { Queries } from '../api/queries';

/**
 * Quick health check of the sports GraphQL queries AutoBet needs. Stake removes fields from time to
 * time ("Cannot query field …"); without this check AutoBet just scans empty with no clear reason.
 */

const SCHEMA_ERROR_PATTERNS = [
  /cannot query field/i,
  /unknown argument/i,
  /unknown type/i,
  /is not defined by type/i,
  /must have a selection of subfields/i,
  /expected type .* found/i,
  /variable "\$[^"]+" of (required )?type/i,
  /argument "[^"]+" of (required )?type .* is required/i,
];

/** True when a GraphQL error message means the app's query no longer fits Stake's schema. */
export function isSchemaErrorMessage(message: string): boolean {
  const m = String(message || '');
  return SCHEMA_ERROR_PATTERNS.some((re) => re.test(m));
}

export interface SchemaCheckResult {
  /** Queries whose shape Stake rejects (need a code fix). */
  problems: string[];
  /** Other failures (network, auth, rate limit) — informational. */
  warnings: string[];
}

async function probe(name: string, query: string, variables: Record<string, unknown>, out: SchemaCheckResult): Promise<any> {
  try {
    return await StakeApi.query<any>(query, variables);
  } catch (err) {
    const msg = String((err as Error)?.message || err || '');
    if (isSchemaErrorMessage(msg)) out.problems.push(`${name}: ${msg}`);
    else out.warnings.push(`${name}: ${msg}`);
    return null;
  }
}

export async function checkSportsSchema(userName?: string): Promise<SchemaCheckResult> {
  const out: SchemaCheckResult = { problems: [], warnings: [] };
  const sports = await probe('SportListMenu', Queries.SportListMenu, { type: 'upcoming', limit: 1, offset: 0, sportType: 'sport' }, out);
  const sportSlug = sports?.data?.sportList?.[0]?.slug;
  if (sportSlug) {
    await probe('SportIndex', Queries.SportIndex, { sport: sportSlug, group: 'main', type: 'upcoming', limit: 1 }, out);
  }
  const fixtures = await probe('FixtureList', Queries.FixtureList, { type: 'upcoming', groups: 'main', offset: 0, limit: 1, sportType: 'sport' }, out);
  const fixtureSlug = fixtures?.data?.fixtureList?.[0]?.slug;
  if (fixtureSlug) {
    await probe('FetchFixtureMarkets', Queries.FetchFixtureMarkets, { fixture: fixtureSlug, groups: ['main'] }, out);
  }
  if (userName) {
    await probe('FetchActiveSportBets', Queries.FetchActiveSportBets, { limit: 1, offset: 0, name: userName }, out);
  }
  return out;
}
