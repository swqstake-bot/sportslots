/**
 * Stake sports promotions from Stake's public CMS (Sanity, same source as the casino promotions).
 * Only promotions in the categories "sports" and "esports" that are visible and not over yet.
 */
import { textHash } from '../utils/aiResultCache';

const SANITY_URL = 'https://tdrhge4k.apicdn.sanity.io/v2023-03-26/data/query/stake-com-production';
const CACHE_MS = 30 * 60 * 1000;
/** Promotions that start within this time are listed too (marked as upcoming). */
const UPCOMING_MS = 3 * 24 * 60 * 60 * 1000;

const QUERY = `*[_type=="promotionFresh" && language=="en" && dateRange.end >= $now
  && count((categories[]->slug.current)[@ in ["sports","esports"]]) > 0]
  | order(orderRank)
  {"slug":slug.current,title,summary,dateRange,hidden,isDisplayed,"categories":categories[]->slug.current,callToAction,overview,termsAndConditions}`;

export interface SportsPromotion {
  slug: string;
  title: string;
  summary: string;
  category: 'sports' | 'esports';
  start: string | null;
  end: string | null;
  upcoming: boolean;
  url: string;
  overviewText: string;
  termsText: string;
  /** Changes when the promotion text changes (used to cache AI answers). */
  textHash: string;
}

interface PortableBlock {
  _type?: string;
  listItem?: string;
  style?: string;
  children?: Array<{ text?: string }>;
  rows?: Array<{ cells?: unknown[] }>;
}

/** Sanity portable text (blocks and tables) as plain text with one line per block or table row. */
export function portableTextToPlain(blocks: unknown): string {
  if (!Array.isArray(blocks)) return '';
  const lines: string[] = [];
  for (const raw of blocks as PortableBlock[]) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw._type === 'block') {
      const text = (raw.children || []).map((c) => (typeof c?.text === 'string' ? c.text : '')).join('').trim();
      if (!text) continue;
      if (raw.listItem) lines.push(`- ${text}`);
      else if (raw.style && /^h\d$/.test(raw.style)) lines.push(`## ${text}`);
      else lines.push(text);
    } else if (raw._type === 'table') {
      for (const row of raw.rows || []) {
        const cells = (row?.cells || []).map((c) => String(c ?? '').trim());
        if (cells.some(Boolean)) lines.push(cells.join(' | '));
      }
    }
  }
  return lines.join('\n');
}

interface RawPromotion {
  slug?: string;
  title?: string;
  summary?: string;
  dateRange?: { start?: string | null; end?: string | null };
  hidden?: boolean | null;
  isDisplayed?: boolean | null;
  categories?: Array<string | null> | null;
  overview?: unknown;
  termsAndConditions?: unknown;
}

/** Turns CMS documents into the list shown in the app: visible, not over, started or starting within 3 days. */
export function normalizeSportsPromotions(docs: unknown, now = Date.now()): SportsPromotion[] {
  if (!Array.isArray(docs)) return [];
  const out: SportsPromotion[] = [];
  const seen = new Set<string>();
  for (const doc of docs as RawPromotion[]) {
    const slug = String(doc?.slug || '').trim();
    if (!slug || seen.has(slug) || doc.hidden === true || doc.isDisplayed === false) continue;
    const end = doc.dateRange?.end || null;
    const start = doc.dateRange?.start || null;
    const endMs = end ? Date.parse(end) : NaN;
    const startMs = start ? Date.parse(start) : NaN;
    if (Number.isFinite(endMs) && endMs < now) continue;
    if (Number.isFinite(startMs) && startMs > now + UPCOMING_MS) continue;
    const cats = (doc.categories || []).filter(Boolean) as string[];
    const overviewText = portableTextToPlain(doc.overview);
    const termsText = portableTextToPlain(doc.termsAndConditions);
    seen.add(slug);
    out.push({
      slug,
      title: String(doc.title || slug),
      summary: String(doc.summary || '').trim(),
      category: cats.includes('sports') ? 'sports' : 'esports',
      start,
      end,
      upcoming: Number.isFinite(startMs) && startMs > now,
      url: `https://stake.com/en/promotions/promotion/${encodeURIComponent(slug)}`,
      overviewText,
      termsText,
      textHash: textHash(`${doc.title}\n${overviewText}\n${termsText}`),
    });
  }
  return out;
}

let cache: { at: number; list: SportsPromotion[] } | null = null;

export async function fetchSportsPromotions(force = false): Promise<SportsPromotion[]> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.list;
  const params = new URLSearchParams({ query: QUERY, $now: JSON.stringify(new Date().toISOString()) });
  const res = await window.electronAPI.proxyRequest({
    url: `${SANITY_URL}?${params.toString()}`,
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`Stake promotions: HTTP ${res.status}`);
  const json = typeof res.data === 'string' ? JSON.parse(res.data || '{}') : res.data;
  const list = normalizeSportsPromotions(json?.result);
  cache = { at: Date.now(), list };
  return list;
}
