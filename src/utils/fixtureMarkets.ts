import { StakeApi } from '../api/client';
import { Queries } from '../api/queries';
import { MAIN_FIXTURE_MARKET_GROUP_SLUGS } from '../constants/fixtureMarketGroups';

export type SportMarketOutcomePreview = {
  id: string;
  name: string;
  odds: number;
  active: boolean;
};

export type SportMarketPreview = {
  id: string;
  name: string;
  status: string;
  extId?: string;
  specifiers?: string | null;
  outcomes: SportMarketOutcomePreview[];
};

export type SportGroupTemplatePreview = {
  extId?: string;
  name: string;
  markets: SportMarketPreview[];
};

export type SportGroupPreview = {
  id?: string;
  name: string;
  translation?: string | null;
  rank?: number;
  templates: SportGroupTemplatePreview[];
};

function normalizeGroups(raw: unknown): SportGroupPreview[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((g: Record<string, unknown>) => ({
    id: g.id as string | undefined,
    name: (g.name as string) ?? '',
    translation: g.translation as string | null | undefined,
    rank: g.rank as number | undefined,
    templates: Array.isArray(g.templates)
      ? (g.templates as Record<string, unknown>[]).map((t) => ({
          extId: t.extId as string | undefined,
          name: (t.name as string) ?? '',
          markets: Array.isArray(t.markets)
            ? (t.markets as Record<string, unknown>[]).map((m) => ({
                id: (m.id as string) ?? '',
                name: (m.name as string) ?? '',
                status: (m.status as string) ?? '',
                extId: m.extId as string | undefined,
                specifiers: m.specifiers as string | null | undefined,
                outcomes: Array.isArray(m.outcomes)
                  ? (m.outcomes as Record<string, unknown>[]).map((o) => ({
                      id: (o.id as string) ?? '',
                      name: (o.name as string) ?? '',
                      odds: typeof o.odds === 'number' ? o.odds : 0,
                      active: Boolean(o.active),
                    }))
                  : [],
              }))
            : [],
        }))
      : [],
  }));
}

export async function fetchFixtureMarketsSnapshot(
  fixtureSlug: string,
  groupSlugs: readonly string[] = MAIN_FIXTURE_MARKET_GROUP_SLUGS
): Promise<{ fixtureName: string; fixtureSlug: string; groups: SportGroupPreview[] }> {
  const groups = [...groupSlugs];
  const res = await StakeApi.query<{
    slugFixture?: { name?: string; slug?: string; groups?: unknown };
  }>(Queries.FetchFixtureMarkets, { fixture: fixtureSlug, groups });

  const sf = res.data?.slugFixture;
  if (!sf) {
    throw new Error('Fixture not found (check slug or login).');
  }
  return {
    fixtureName: sf.name || fixtureSlug,
    fixtureSlug: sf.slug || fixtureSlug,
    groups: normalizeGroups(sf.groups),
  };
}
