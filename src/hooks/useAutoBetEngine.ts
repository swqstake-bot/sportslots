import { useEffect, useRef, useState, useCallback } from 'react';
import { useAutoBetStore } from '../store/autoBetStore';
import { useUserStore } from '../store/userStore';
import { getT } from '../i18n/useT';
import { formatTimes, formatUsd } from '../components/Pult/pultFormat';
import { strategyText } from '../components/AutoBet/sportText';
import { fetchAllActiveSportBets } from '../services/activeSportBets';
import { StakeApi } from '../api/client';
import { Queries } from '../api/queries';
import { setShieldOdds } from '../store/shieldOddsCache';
import { fetchCurrencyRates } from '../components/Casino/api/stakeChallenges';
import { resolveTournamentScope } from '../utils/tournamentScope';
import { MAIN_FIXTURE_MARKET_GROUP_SLUGS } from '../constants/fixtureMarketGroups';
import { placeSportBetWithPolicy } from '../services/sportsRuntime';
import {
  ACTIVE_SPORT_BETS_LIMIT_PROBE_OFFSET,
  ACTIVE_SPORT_BETS_MAX_TOTAL,
  isActiveSportBetsLimitError,
} from '../constants/sportsBetLimits';
import {
  marketKeywordHaystack,
  normalizeMatchText,
  parseMarketKeywords,
  passesMarketKeywordFilter,
} from '../utils/marketKeywordFilter';
import {
  fixturePassesKickoffWindow,
  formatKickoffWindowLog,
  getKickoffWindowBounds,
} from '../utils/fixtureKickoff';
import {
  addDailyStakeUsd,
  addToExposure,
  exposureFromBets,
  marketMarginPct,
  outcomeUnderCap,
  readDailyStakeUsd,
  riskLimitStopReason,
  sessionNetUsd,
  slipSignature,
  strategyPool,
  strategyTargetLegs,
} from '../utils/autoBetStrategy';
import { getFinishedSportBetsSnapshot } from '../store/finishedSportBets';
import { recordPlacedBet } from '../store/betJournalStore';
import { useProfilesStore } from '../store/profilesStore';
import { checkSportsSchema } from '../services/sportsSchemaCheck';
import { filterEntries, type BetJournalEntry } from '../utils/betJournal';
import { useBetJournalStore } from '../store/betJournalStore';
import { calibrationFor, calibrationRows, type CalibrationRow } from '../utils/calibration';
import { minimumStakeUsd, sizeStakeUsd } from '../utils/stakeSizing';

// Helper to generate UUID for bets
const generateUUID = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

// Check if sport is Esport
const isEsport = (slug: string) => {
  const esports = ['esports', 'csgo','crossfire','cs2', 'dota2', 'league-of-legends', 'valorant', 'call-of-duty', 'rainbow-six', 'starcraft', 'fifa', 'nba2k','LoL', 'ecricket'];
  return esports.some(e => slug.toLowerCase().includes(e));
};

/**
 * Live-Erkennung wie in FixtureCard: Stake setzt nicht immer `fixture.status` auf live,
 * oft steht der Lauf nur in `eventStatus.matchStatus` (live / in_play / inplay).
 */
function isFixtureLiveMatch(fixture: { status?: string; eventStatus?: { matchStatus?: string } }): boolean {
  const s = (fixture.status || '').toLowerCase();
  if (s === 'live' || s === 'in_progress') return true;
  const ms = String(fixture.eventStatus?.matchStatus ?? '').toLowerCase();
  return ms === 'live' || ms === 'in_play' || ms === 'inplay';
}

/** Anstoßzeit aus SportFixture (data Match/Outright); fehlt → +∞ damit ans Ende sortiert. */
function getFixtureStartTimeMs(fixture: any): number {
  const d = fixture?.data;
  if (!d || typeof d !== 'object') return Number.MAX_SAFE_INTEGER;
  const raw = (d as { startTime?: unknown; endTime?: unknown }).startTime ?? (d as { endTime?: unknown }).endTime;
  if (raw == null || raw === '') return Number.MAX_SAFE_INTEGER;
  const ms = typeof raw === 'number' ? raw : Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
}

/**
 * Upcoming: nächste Spiele zuerst (kein Zufall, sonst landen Scheine auf weit entfernten Partien).
 * Live-only: weiter zufällig mischen. All: zuerst Live, dann Upcoming nach Anstoß.
 */
function sortSportBetCandidates(
  candidates: Array<{ fixtureStartTimeMs?: number; isLive?: boolean }>,
  gameType: 'live' | 'upcoming' | 'all',
  forceUpcoming: boolean
): void {
  const upcomingOnly = forceUpcoming || gameType === 'upcoming';
  const liveOnly = gameType === 'live' && !forceUpcoming;
  if (liveOnly) {
    candidates.sort(() => Math.random() - 0.5);
    return;
  }
  if (upcomingOnly) {
    candidates.sort(
      (a, b) => (a.fixtureStartTimeMs ?? Number.MAX_SAFE_INTEGER) - (b.fixtureStartTimeMs ?? Number.MAX_SAFE_INTEGER)
    );
    return;
  }
  candidates.sort((a, b) => {
    const aLive = a.isLive ? 0 : 1;
    const bLive = b.isLive ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;
    return (a.fixtureStartTimeMs ?? Number.MAX_SAFE_INTEGER) - (b.fixtureStartTimeMs ?? Number.MAX_SAFE_INTEGER);
  });
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

/** RandomOdds: Kandidaten sind schon im Min–Max-Quotenbereich; Reihenfolge zufällig statt Anstoß/Live-Sortierung. */
function applyCandidateOrder(
  strategy: string,
  candidates: Array<{ fixtureStartTimeMs?: number; isLive?: boolean }>,
  gameType: 'live' | 'upcoming' | 'all',
  forceUpcoming: boolean
): void {
  if (strategy === 'RandomOdds') {
    shuffleInPlace(candidates);
    return;
  }
  sortSportBetCandidates(candidates, gameType, forceUpcoming);
}

/**
 * Baut einen Schein mit zufälliger Spiel- und Zeilenauswahl (nicht „erste passende Zeilen“ in Sortierreihenfolge).
 * Verhindert, dass bei vielen Outcomes pro Spiel die Rotation nur minimal springt und fast dieselben 13er entstehen.
 */
function buildSlipRandomized(
  candidates: any[],
  targetLegs: number,
  isCompatible: (newCand: any, currentSelections: any[]) => boolean
): any[] {
  const byFixture = new Map<string, any[]>();
  for (const c of candidates) {
    if (!byFixture.has(c.fixtureId)) byFixture.set(c.fixtureId, []);
    byFixture.get(c.fixtureId)!.push(c);
  }
  const sel: any[] = [];
  const usedFixtures = new Set<string>();
  for (let leg = 0; leg < targetLegs; leg++) {
    const eligible: { fixtureId: string; outs: any[] }[] = [];
    for (const [fid, outs] of byFixture) {
      if (usedFixtures.has(fid)) continue;
      const compatible = outs.filter((o) => isCompatible(o, sel));
      if (compatible.length) eligible.push({ fixtureId: fid, outs: compatible });
    }
    if (eligible.length === 0) break;
    const bucket = eligible[Math.floor(Math.random() * eligible.length)];
    const pick = bucket.outs[Math.floor(Math.random() * bucket.outs.length)];
    sel.push(pick);
    usedFixtures.add(bucket.fixtureId);
  }
  return sel;
}

/**
 * slugTournament.fixtureList expects SportSearchEnum; Stake uses `active` for open markets (see TournamentIndex),
 * not `upcoming`. Passing `upcoming` can trigger API validation errors (e.g. error.number_less_equal).
 */
function mapTournamentFixtureListType(scanType: string): string {
  if (scanType === 'live') return 'live';
  return 'active';
}

const TOURNAMENT_FIXTURE_LIMIT_CAP = 50;

function clampTournamentFixtureLimit(scanLimit: number | undefined): number {
  const n = scanLimit && scanLimit > 0 ? scanLimit : 50;
  return Math.min(Math.max(1, n), TOURNAMENT_FIXTURE_LIMIT_CAP);
}

function noMoney(currency: string, haveUsd: number, needUsd: number): string {
  return getT()(
    `Das Guthaben in ${currency.toUpperCase()} reicht nicht: ${formatUsd(haveUsd)} da, ${formatUsd(needUsd)} nötig. AutoBet stoppt.`,
    `The balance in ${currency.toUpperCase()} is too low: ${formatUsd(haveUsd)} available, ${formatUsd(needUsd)} needed. AutoBet stops.`
  );
}

function slipText(count: string, legs: number, odds: number, stakeUsd: number): string {
  return getT()(
    `Schein ${count} gesetzt: ${legs} Tipps, Quote ${formatTimes(odds)}, Einsatz ${formatUsd(stakeUsd)}`,
    `Slip ${count} placed: ${legs} legs, odds ${formatTimes(odds)}, stake ${formatUsd(stakeUsd)}`
  );
}

export function useAutoBetEngine() {
  const { isRunning, addLog, stop, updateHeartbeat } = useAutoBetStore();
  const { addActiveBet } = useUserStore();
  const [isProcessing, setIsProcessing] = useState(false);
  const processingRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const placedBetsCount = useRef(0);
  /** Combinations already open or placed this session (never placed twice). */
  const sessionSignaturesRef = useRef<Set<string>>(new Set());
  /** outcomeId → number of open/placed slips containing it (for the per-outcome cap). */
  const outcomeCountsRef = useRef<Map<string, number>>(new Map());
  /** Bet ids placed this session (for stop-loss / take-profit). */
  const sessionBetIdsRef = useRef<Set<string>>(new Set());
  /** Sports GraphQL schema checked once per run. */
  const schemaCheckedRef = useRef(false);
  /** Zählt die Starts: Nach Stoppen und schnellem Neustart endet der alte Durchlauf. */
  const runRef = useRef(0);
  /** Letzte brauchbare Kurse, falls Stake zwischendurch keine liefert. */
  const ratesRef = useRef<Record<string, number>>({});

  // Reset count when starting
  useEffect(() => {
    if (isRunning) {
      runRef.current += 1;
      placedBetsCount.current = 0;
      useAutoBetStore.getState().resetSessionStats();
      const exposure = exposureFromBets(useUserStore.getState().activeBets || []);
      sessionSignaturesRef.current = exposure.signatures;
      outcomeCountsRef.current = exposure.outcomeCounts;
      sessionBetIdsRef.current = new Set();
      schemaCheckedRef.current = false;
    }
  }, [isRunning]);

  const processAutoBet = useCallback(async () => {
    // Always get fresh state from store (so Stop → change settings → Start uses new values)
    const { settings, isRunning: currentIsRunning } = useAutoBetStore.getState();
    const currentUser = useUserStore.getState().user;
    const currentBalances = useUserStore.getState().balances;

    if (processingRef.current || !currentIsRunning || !currentUser) return;
    
    // Clear any pending timeout to avoid double-firing after resume
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    
    processingRef.current = true;
    setIsProcessing(true);
    const run = runRef.current;
    const active = () => runRef.current === run && useAutoBetStore.getState().isRunning;
    let nextScanMs = 30_000;
    const t = getT();

    const tournamentParsed = resolveTournamentScope(settings);
    const startParts = [strategyText(t, settings.strategy).name];
    if (tournamentParsed) startParts.push(`${tournamentParsed.category}/${tournamentParsed.tournament}`);
    else if (settings.sportSlug && !['all', 'starting_soon'].includes(settings.sportSlug)) startParts.push(settings.sportSlug);
    const kickoffLog = formatKickoffWindowLog(settings);
    if (kickoffLog) startParts.push(kickoffLog);
    addLog(`${t('Suchlauf beginnt', 'Scan starts')}: ${startParts.join(', ')}`, 'info');
    updateHeartbeat();
    const kickoffBounds = getKickoffWindowBounds(settings);

    if (placedBetsCount.current >= settings.numberOfBets && (!settings.fillUp || settings.dryRun)) {
      addLog(t(`${settings.numberOfBets} Scheine gesetzt, fertig.`, `${settings.numberOfBets} slips placed, done.`), 'success');
      stop();
      processingRef.current = false;
      setIsProcessing(false);
      return;
    }

    try {
      // 00. Once per run: check that Stake still accepts our sports queries.
      if (!schemaCheckedRef.current) {
        schemaCheckedRef.current = true;
        // Offene Scheine frisch laden, damit keine Kombination doppelt gesetzt wird.
        const open = await fetchAllActiveSportBets(currentUser.name).catch(() => null);
        if (open?.length) {
          useUserStore.getState().setActiveBets(open);
          const exposure = exposureFromBets(open);
          sessionSignaturesRef.current = exposure.signatures;
          outcomeCountsRef.current = exposure.outcomeCounts;
        }
        const schema = await checkSportsSchema(currentUser.name);
        if (schema.problems.length > 0) {
          for (const p of schema.problems) addLog(`${t('Stake hat etwas geändert', 'Stake changed something')}: ${p}`, 'error');
          addLog(t('AutoBet ist gestoppt, dafür braucht die App ein Update.', 'AutoBet stopped, the app needs an update for this.'), 'error');
          stop();
          return;
        }
        if (schema.warnings.length > 0) {
          addLog(`${t('Prüfung unvollständig', 'Check incomplete')}: ${schema.warnings[0].slice(0, 160)}`, 'warning');
        }
      }
      if (settings.dryRun) {
        addLog(t('Übung: Scheine werden nur gebaut, nicht gesetzt.', 'Practice: slips are only built, not placed.'), 'warning');
      }

      // 0. Fetch Currency Rates (for USD conversion) with retry
      let ratesMap: Record<string, number> = {};
      let fxFetchSuccess = false;
      const maxFxRetries = 3;
      const needsCurrency = settings.currency.toLowerCase() !== 'usd';
      
      for (let attempt = 1; attempt <= maxFxRetries; attempt++) {
        try {
          const rates = await fetchCurrencyRates('');
          if (rates && (!needsCurrency || Number(rates[settings.currency.toLowerCase()]) > 0)) {
            ratesMap = rates;
            ratesRef.current = rates;
            fxFetchSuccess = true;
            break;
          } else if (needsCurrency) {
            throw new Error('rate missing');
          }
        } catch (err) {
          console.warn(`Failed to fetch currency rates (attempt ${attempt}/${maxFxRetries})`, err);
          if (attempt < maxFxRetries && needsCurrency) {
            const backoffMs = 2000 * Math.pow(2, attempt - 1);
            await new Promise(resolve => setTimeout(resolve, backoffMs));
          }
        }
      }
      
      if (!active()) return;
      if (!fxFetchSuccess) ratesMap = ratesRef.current;
      if (!fxFetchSuccess && needsCurrency && !(Number(ratesMap[settings.currency.toLowerCase()]) > 0)) {
        addLog(t(`Kein Kurs für ${settings.currency.toUpperCase()}. AutoBet stoppt, weil der Einsatz nicht umgerechnet werden kann.`, `No rate for ${settings.currency.toUpperCase()}. AutoBet stops because the stake cannot be converted.`), 'error');
        stop();
        processingRef.current = false;
        setIsProcessing(false);
        return;
      }

      // 0. Check Active Bets Limit (Stake account cap)
      let isLimitReached = false;
      
      try {
        const activeBetsCheck = await StakeApi.query<any>(Queries.FetchActiveSportBets, {
          limit: 1,
          offset: ACTIVE_SPORT_BETS_LIMIT_PROBE_OFFSET,
          name: currentUser.name
        });
        
        if (activeBetsCheck.data?.user?.activeSportBets && activeBetsCheck.data.user.activeSportBets.length > 0) {
            isLimitReached = true;
        }
      } catch (err) {
          // If query fails, assume not reached to be safe, or log warning
          console.warn("Failed to check active bets limit", err);
      }

      if (isLimitReached) {
        if (settings.fillUp) {
            const waitMs = 60000 + Math.random() * 120000; // 1–3 min zufällig
            addLog(t(`${ACTIVE_SPORT_BETS_MAX_TOTAL} Scheine sind offen, mehr erlaubt Stake nicht. Nächster Versuch in ${Math.round(waitMs / 60000)} min.`, `${ACTIVE_SPORT_BETS_MAX_TOTAL} slips are open, Stake allows no more. Next try in ${Math.round(waitMs / 60000)} min.`), 'warning');
            nextScanMs = waitMs;
            return;
        } else {
            addLog(t(`${ACTIVE_SPORT_BETS_MAX_TOTAL} Scheine sind offen, mehr erlaubt Stake nicht. AutoBet stoppt.`, `${ACTIVE_SPORT_BETS_MAX_TOTAL} slips are open, Stake allows no more. AutoBet stops.`), 'error');
            stop();
            processingRef.current = false;
            setIsProcessing(false);
            return;
        }
      }

      // 0b. Session risk limits (stop-loss / take-profit / stake caps)
      const toUsdAmount = (amount: number, currency: string): number | null => {
        const cur = String(currency || '').toLowerCase();
        if (cur === 'usd') return amount;
        const rate = ratesMap[cur];
        return Number.isFinite(rate) && rate > 0 ? amount * rate : null;
      };
      const limitReason = (limits: typeof settings, nextStakeUsd: number) => riskLimitStopReason(limits, {
        sessionNetUsd: sessionNetUsd(sessionBetIdsRef.current, getFinishedSportBetsSnapshot(), toUsdAmount).netUsd,
        sessionInvestedUsd: useAutoBetStore.getState().investedUsd,
        dailyStakedUsd: readDailyStakeUsd(),
        nextStakeUsd,
      });
      const cycleRisk = limitReason(settings, 0);
      if (cycleRisk) {
        addLog(`${cycleRisk} ${t('AutoBet stoppt.', 'AutoBet stops.')}`, 'warning');
        stop();
        return;
      }

      // 1. Check Balance
      const currentBalance = currentBalances[settings.currency.toLowerCase()] || 0;
      
      let initialExchangeRate = 1;
      const initialCurrency = settings.currency.toLowerCase();
      if (initialCurrency !== 'usd') {
         if (ratesMap[initialCurrency]) {
             initialExchangeRate = ratesMap[initialCurrency];
         } else {
             addLog(t(`Kein Kurs für ${settings.currency.toUpperCase()}. AutoBet stoppt.`, `No rate for ${settings.currency.toUpperCase()}. AutoBet stops.`), 'error');
             stop();
             return;
         }
      }

      const firstStakeUsd = minimumStakeUsd(settings);
      const initialCryptoAmount = parseFloat((firstStakeUsd / initialExchangeRate).toFixed(8));
      
      if (currentBalance < initialCryptoAmount) {
        addLog(noMoney(settings.currency, currentBalance * initialExchangeRate, firstStakeUsd), 'error');
        stop();
        return;
      }

      if (!tournamentParsed && settings.eventTournamentUrl?.trim()) {
        addLog(t('Der Turnier-Link passt nicht. Nimm den Link der Turnierseite bei Stake.', 'The tournament link does not fit. Use the link of the tournament page on Stake.'), 'error');
        stop();
        processingRef.current = false;
        setIsProcessing(false);
        return;
      }

      // 2. Determine Sports to Scan
      let sportsToScan: { name: string; slug: string; type?: string }[] = [];

      if (tournamentParsed) {
        sportsToScan = [{ name: tournamentParsed.tournament, slug: tournamentParsed.sport }];
      } else if (settings.sportSlug === 'starting_soon') {
        // "Starting Soon" uses a single mixed query, so we create a dummy "sport" entry to trigger the loop once
        sportsToScan = [{ name: 'Starting Soon', slug: 'starting_soon' }];
      } else if (settings.sportSlug && settings.sportSlug !== 'all') {
        sportsToScan = [{ name: settings.sportSlug, slug: settings.sportSlug }];
      } else {
        // Fetch Top Sports (Standard "All" behavior)
        // Force 'upcoming' if Shield is enabled OR Ignore Live Games is checked
        const forceUpcoming = settings.stakeShield?.enabled || settings.ignoreLiveGames;
        
        if (settings.stakeShield?.enabled && settings.gameType === 'live') {
             addLog(t('Stake Shield gibt es nicht für laufende Spiele. Gesucht wird nur vor dem Anstoß.', 'Stake Shield is not available for live events. Only upcoming events are searched.'), 'warning');
        } else if (settings.ignoreLiveGames && settings.gameType === 'live') {
             addLog(t('Laufende Spiele werden ausgelassen. Gesucht wird nur vor dem Anstoß.', 'Live events are skipped. Only upcoming events are searched.'), 'warning');
        }
        
        const typeParam = forceUpcoming ? 'upcoming' : (settings.gameType === 'live' ? 'live' : 'upcoming'); 
        
        const sportRes = await StakeApi.query<any>(Queries.SportListMenu, {
          type: typeParam,
          limit: 10,
          offset: 0,
          sportType: 'sport'
        });

        if (!sportRes.data?.sportList) {
          throw new Error(t('Die Sportarten ließen sich nicht laden.', 'The list of sports could not be loaded.'));
        }
        sportsToScan = sportRes.data.sportList.slice(0, 5); // Limit to top 5
        const sportNames = sportsToScan.map(s => s.name).join(', ');
        addLog(`${t('Sportarten', 'Sports')}: ${sportNames}`, 'info');
      }

      const candidates: any[] = [];

      // 3. Fetch Fixtures for each sport
      const marketIncludeKw = parseMarketKeywords(settings.marketIncludeKeywords);
      const marketExcludeKw = parseMarketKeywords(settings.marketExcludeKeywords);
      const outcomeIncludeKw = parseMarketKeywords(settings.outcomeIncludeKeywords);
      const rejections = { status: 0, kickoff: 0, odds: 0, marketStatus: 0, outcomeStatus: 0, noMarkets: 0, marketFilter: 0 };
      let fixturesSeen = 0;
      const eventWords = tournamentParsed ? [] : parseMarketKeywords(settings.eventFilter);

      let tournamentProcessed = false;

      for (const sport of sportsToScan) {
        // Check running state again between fetches
        if (!active()) break;
        /** Spiele in Folge, deren Märkte alle gesperrt sind: dann ist die Liste veraltet. */
        let closedInRow = 0;

        // Force upcoming if Shield is enabled OR if Ignore Live Games is checked
        const forceUpcoming = settings.stakeShield?.enabled || settings.ignoreLiveGames;
        
        // Determine types to fetch based on settings
        // If forceUpcoming is true, we ONLY fetch 'upcoming'
        // Otherwise we respect the gameType setting (live, upcoming, or all)
        const typesToFetch = forceUpcoming ? ['upcoming'] : (settings.gameType === 'all' ? ['live', 'upcoming'] : [settings.gameType]);

        for (const type of typesToFetch) {
            if (tournamentParsed && tournamentProcessed) continue;
            if (!active()) break;
            try {
                let fixtures: any[] = [];

                if (tournamentParsed) {
                    tournamentProcessed = true;
                    const loadTournamentFixtures = async (group: string) => {
                        const map = new Map<string, any>();
                        const apiLimit = clampTournamentFixtureLimit(settings.scanLimit);
                        for (const listType of typesToFetch) {
                            const apiType = mapTournamentFixtureListType(listType);
                            const fixtureRes = await StakeApi.query<any>(Queries.SlugTournamentFixtureList, {
                                sport: tournamentParsed.sport,
                                category: tournamentParsed.category,
                                tournament: tournamentParsed.tournament,
                                group,
                                type: apiType,
                                limit: apiLimit,
                            });
                            const slugTournament = fixtureRes.data?.slugTournament;
                            if (!slugTournament) {
                                addLog(t(`Stake kennt das Turnier ${tournamentParsed.tournament} nicht.`, `Stake does not know the tournament ${tournamentParsed.tournament}.`), 'warning');
                                continue;
                            }
                            for (const f of slugTournament.fixtureList || []) {
                                if (f?.id) map.set(f.id, f);
                            }
                        }
                        return Array.from(map.values()).slice(0, settings.scanLimit || 50);
                    };
                    fixtures = await loadTournamentFixtures('main');
                    if (fixtures.length === 0 && tournamentParsed.sport === 'mma') {
                        fixtures = await loadTournamentFixtures('threeway');
                    }
                    addLog(t(`${fixtures.length} Spiele im Turnier`, `${fixtures.length} events in the tournament`), 'info');
                } else if (sport.slug === 'starting_soon') {
                    // Special Query for Starting Soon (Mixed)
                    // Use FixtureList query which supports mixed sports
                    // "upcoming" type usually sorts by time
                    const fixtureRes = await StakeApi.query<any>(Queries.FixtureList, {
                        type: 'upcoming',
                        groups: 'main',
                        offset: 0,
                        limit: Math.min(settings.scanLimit || 50, 50),
                        sportType: 'sport'
                    });

                    if (fixtureRes.data?.fixtureList) {
                        fixtures = fixtureRes.data.fixtureList;
                    }
                } else {
                    // Standard Sport Specific Query
                    const fixtureRes = await StakeApi.query<any>(Queries.SportIndex, {
                  sport: sport.slug,
                  group: 'main',
                  type: forceUpcoming ? 'upcoming' : (type === 'live' ? 'live' : 'upcoming'),
                  limit: Math.min(settings.scanLimit || 50, 50) // Cap at 50 for API request
                });
    
                    // Aggregate fixtures from firstTournament AND tournamentList (same logic as useLiveFixtures)
                    const slugSport = fixtureRes.data?.slugSport;
                    if (!slugSport) {
                        continue;
                    }
    
                    const firstTournamentList = slugSport.firstTournament || [];
                    const firstTournamentFixtures = firstTournamentList[0]?.fixtureList || [];
                    const otherTournaments = slugSport.tournamentList || [];
                    const otherFixtures = otherTournaments.flatMap((t: any) => t.fixtureList || []);
                    
                    // Combine and Dedup by ID
                    const allFixturesRaw = [...firstTournamentFixtures, ...otherFixtures];
                    const uniqueMap = new Map();
                    allFixturesRaw.forEach((f: any) => {
                        if (f && f.id) uniqueMap.set(f.id, f);
                    });
                    // Slice to user's desired limit (even if > 50, because we aggregated multiple tournaments)
                    fixtures = Array.from(uniqueMap.values()).slice(0, settings.scanLimit || 50);
                }
                
                fixturesSeen += fixtures.length;
                
                // 4. Extract Candidates (Outcomes)
                for (const fixture of fixtures) {
                if (!active()) break;
                if (closedInRow > 10) break;

                // For live games, status might be 'active' or 'live'
                // For upcoming, status is usually 'scheduled' or 'active'
                // Let's rely on the query result mainly, but check basic status
                if (fixture.status === 'cancelled' || fixture.status === 'suspended') {
                    rejections.status++;
                    continue;
                }
                
                // Shield / Ignore Live: auch wenn nur `eventStatus.matchStatus` Live meldet (siehe FixtureCard).
                if (settings.stakeShield?.enabled || settings.ignoreLiveGames) {
                    if (isFixtureLiveMatch(fixture)) {
                        rejections.status++;
                        continue;
                    }
                }

                if (!fixturePassesKickoffWindow(getFixtureStartTimeMs(fixture), kickoffBounds)) {
                    rejections.kickoff++;
                    continue;
                }
                
                // Event Filter (Keywords) — skipped when a tournament URL scopes fixtures already
                if (eventWords.length > 0) {
                    const names = marketKeywordHaystack([fixture.name, fixture.tournament?.name, fixture.tournament?.category?.name]);
                    if (!eventWords.some((word) => names.includes(word))) continue;
                }

                // Fetch Detailed Markets (Undercards)
                let fixtureGroups = fixture.groups;
                
                if (!fixture.slug) {
                    console.warn(`Fixture ${fixture.name} has no slug, skipping details fetch`);
                } else {
                    try {
                        // Fetch details to find more markets (undercards)
                        // Use a broad list of groups to cover most sports
                        // Removed 'all' to avoid potential conflict, focused on specific market groups
                        const groupList = [...MAIN_FIXTURE_MARKET_GROUP_SLUGS];
                        
                        // Only fetch details if we really need them (e.g. if main groups are empty or we want deep markets)
                        // For now, always fetch to ensure we see everything as requested
                        const detailsRes = await StakeApi.query<any>(Queries.FetchFixtureMarkets, {
                            fixture: fixture.slug,
                            groups: groupList
                        });
                        
                        if (detailsRes.data?.slugFixture?.groups) {
                            fixtureGroups = detailsRes.data.slugFixture.groups;
                        } else {
                            // console.warn(`No groups found in details for ${fixture.name} (slug: ${fixture.slug})`);
                        }
                    } catch (err) {
                        console.warn(`Failed to fetch details for ${fixture.name}`, err);
                        // Continue with basic groups
                    }
                }

                // Check Odds and Market
                let hasMarkets = false;
                let openMarkets = 0;
                if (fixtureGroups) {
                    for (const group of fixtureGroups) {
                    if (group.templates) {
                        for (const template of group.templates) {
                        // Usually Winner or Match Winner
                        if (!template.markets) continue;
                        hasMarkets = true;
                        
                        for (const market of template.markets) {
                            // Relax status check for upcoming games? No, only active markets can be bet on.
                            // But maybe status string is different?
                            if (market.status !== 'active' && market.status !== 'open') {
                                rejections.marketStatus++;
                                continue;
                            }
                            
                            openMarkets++;

                            const marginPct = marketMarginPct(
                              (market.outcomes || []).filter((o: any) => o?.active).map((o: any) => Number(o.odds))
                            );

                            const marketHaystack = marketKeywordHaystack([
                              group.name,
                              group.translation,
                              template.name,
                              market.name,
                              market.specifiers,
                              fixture.name,
                            ]);

                            if (marketExcludeKw.length > 0 && !passesMarketKeywordFilter(marketHaystack, [], marketExcludeKw)) {
                              rejections.marketFilter++;
                              continue;
                            }
                            
                            for (const outcome of market.outcomes) {
                                // Fix: Check outcome.active (boolean) instead of outcome.status (undefined in fragment)
                                if (!outcome.active) {
                                    rejections.outcomeStatus++;
                                    continue;
                                }

                                const outcomeHaystack = marketKeywordHaystack([
                                  marketHaystack,
                                  outcome.name,
                                ]);

                                if (marketIncludeKw.length > 0 && !passesMarketKeywordFilter(outcomeHaystack, marketIncludeKw, [])) {
                                  rejections.marketFilter++;
                                  continue;
                                }

                                // Stake Shield: Quarter Lines Check
                                // If Shield is enabled (strict or normal), we must avoid Quarter Lines (e.g. 1.25, 2.75)
                                // Quarter lines usually appear in outcome names like "Over 2.25", "Under 1.75", "Asian Handicap -0.25"
                                if (settings.stakeShield?.enabled) {
                                    const name = outcome.name || '';
                                    // Regex to find numbers ending in .25 or .75
                                    // Matches: 1.25, 2.75, -0.25, +1.75
                                    const isQuarterLine = /\d+\.(25|75)\b/.test(name);
                                    if (isQuarterLine) {
                                        // console.log(`Skipping Quarter Line outcome: ${name}`);
                                        continue;
                                    }
                                }

                                if (outcomeIncludeKw.length > 0) {
                                  const outcomeName = normalizeMatchText(outcome.name);
                                  if (!outcomeIncludeKw.some((k) => outcomeName.includes(k))) {
                                    rejections.marketFilter++;
                                    continue;
                                  }
                                }
                            
                            const odds = outcome.odds;
                            if (odds >= settings.minOdds && odds <= settings.maxOdds) {
                                candidates.push({
                                fixtureId: fixture.id,
                                fixtureName: fixture.name,
                                marketId: market.id,
                                outcomeId: outcome.id,
                                outcomeName: outcome.name,
                                odds: odds,
                                sportSlug: fixture.tournament?.category?.sport?.slug || sport.slug,
                                isLive: isFixtureLiveMatch(fixture),
                                fixtureStartTimeMs: getFixtureStartTimeMs(fixture),
                                marginPct: marginPct ?? undefined,
                                });
                            } else {
                                rejections.odds++;
                            }
                            }
                        }
                        }
                    }
                    }
                }
                if (!hasMarkets) rejections.noMarkets++;
                closedInRow = hasMarkets && openMarkets === 0 ? closedInRow + 1 : 0;
                }
                

            } catch (err: any) {
                console.error(`Error fetching fixtures for ${sport.name} (${type})`, err);
                addLog(`${sport.name}: ${t('Spiele nicht geladen', 'events not loaded')} (${err.message || '?'})`, 'error');
            }
        }
      }

      const forceUpcomingGlobal = settings.stakeShield?.enabled || settings.ignoreLiveGames;
      applyCandidateOrder(settings.strategy, candidates, settings.gameType, forceUpcomingGlobal);

      // 5. Pick (order: upcoming = nächster Anstoß zuerst; live-only = zufällig)
      const rejectedCount =
        rejections.status +
        rejections.kickoff +
        rejections.odds +
        rejections.marketStatus +
        rejections.outcomeStatus +
        rejections.noMarkets +
        rejections.marketFilter;
      useAutoBetStore.getState().bumpScanned(candidates.length + rejectedCount);
      if (rejectedCount > 0) useAutoBetStore.getState().bumpSkipped(rejectedCount);
      useAutoBetStore.getState().setLastScan({
        at: Date.now(),
        sports: sportsToScan.map((s) => s.slug || s.name),
        gameType: settings.gameType,
        fixtures: fixturesSeen,
        candidates: candidates.length,
        rejections: { ...rejections },
      });

      if (candidates.length === 0) {
        if (!active()) return;
        addLog(
          t(
            `Nichts Passendes in ${fixturesSeen} Spielen. Aussortiert: ${rejections.odds} wegen der Quote, ${rejections.marketFilter} durch deine Filter, ${rejections.marketStatus + rejections.outcomeStatus} gesperrt, ${rejections.kickoff} wegen der Anstoßzeit, ${rejections.status} Spiele live oder abgesagt. Nächster Suchlauf in 30 s.`,
            `Nothing suitable in ${fixturesSeen} events. Sorted out: ${rejections.odds} because of the odds, ${rejections.marketFilter} by your filters, ${rejections.marketStatus + rejections.outcomeStatus} closed, ${rejections.kickoff} because of the kickoff time, ${rejections.status} events live or cancelled. Next scan in 30 s.`
          ),
          'info'
        );
        return;
      }

      // 5. Select Outcomes and Place Bets (Batch Loop)
      addLog(t(`${candidates.length} passende Tipps in ${fixturesSeen} Spielen`, `${candidates.length} matching picks in ${fixturesSeen} events`), 'info');
      let consecutiveFailures = 0;

      // Use a local balance tracker to prevent overspending before the store updates
      let localAvailableBalance = currentBalance;
      /** Offene + in dieser Session platzierte outcomeId-Kombinationen (nicht erneut wählen). */
      const placedSlipSignatures = sessionSignaturesRef.current;
      const outcomeCounts = outcomeCountsRef.current;

      /** Calibration of own AutoBet results (built once per scan, only for Kelly staking). */
      let calibrationCache: CalibrationRow[] | null = null;

      // Fill-up: place until API account cap; otherwise cap by numberOfBets.
      while (active()) {
        const currentSettings = useAutoBetStore.getState().settings;
        const isDryRun = !!currentSettings.dryRun;
        const fillUpActive = currentSettings.fillUp && !isDryRun;
        const maxBets = fillUpActive ? ACTIVE_SPORT_BETS_MAX_TOTAL : currentSettings.numberOfBets;
        if (!fillUpActive && placedBetsCount.current >= maxBets) break;
        
        // Recalculate crypto amount based on current settings (if user changed amount or currency)
        let loopExchangeRate = 1;
        const loopCurrency = currentSettings.currency.toLowerCase();
        
        if (loopCurrency !== 'usd') {
            if (ratesMap[loopCurrency]) {
                loopExchangeRate = ratesMap[loopCurrency];
            } else {
                addLog(t(`Kein Kurs für ${currentSettings.currency.toUpperCase()}. AutoBet stoppt.`, `No rate for ${currentSettings.currency.toUpperCase()}. AutoBet stops.`), 'error');
                stop();
                return;
            }
        }
        
        // Smallest stake this mode can use (fixed amount, or the minimum for % / Kelly); the real stake is sized per slip below.
        const minStakeUsd = minimumStakeUsd(currentSettings);
        const minCryptoAmount = parseFloat((minStakeUsd / loopExchangeRate).toFixed(8));

        // Safety break if we've tried too many times in one scan without success
        if (consecutiveFailures >= 10) {
            addLog(t('Zehnmal in Folge kein Schein. Die Spiele werden neu geladen.', 'No slip ten times in a row. Events are loaded again.'), 'warning');
            break;
        }

        // Check Balance
        if (localAvailableBalance < minCryptoAmount) {
            addLog(noMoney(currentSettings.currency, localAvailableBalance * loopExchangeRate, minStakeUsd), 'error');
            stop();
            return;
        }

        // Stake limits (session / day) before every bet
        const stakeLimitReason = limitReason(currentSettings, minStakeUsd);
        if (stakeLimitReason) {
            addLog(`${stakeLimitReason} ${t('AutoBet stoppt.', 'AutoBet stops.')}`, 'warning');
            stop();
            return;
        }

        const forceUpcomingLoop = currentSettings.stakeShield?.enabled || currentSettings.ignoreLiveGames;
        applyCandidateOrder(currentSettings.strategy, candidates, currentSettings.gameType, forceUpcomingLoop);

        const minLegsToUse = currentSettings.stakeShield?.enabled 
            ? Math.max(currentSettings.minLegs, (currentSettings.stakeShield.legsThatCanLose || 0) + 1, 3) 
            : currentSettings.minLegs;

        const maxLegsToUse = Math.max(currentSettings.maxLegs, minLegsToUse);

        const maxPerOutcome = Number(currentSettings.maxSlipsPerOutcome) || 0;
        const availableCandidates = maxPerOutcome > 0
            ? candidates.filter((c) => outcomeUnderCap(outcomeCounts, c.outcomeId, maxPerOutcome))
            : candidates;
        const uniqueFixtureCount = new Set(availableCandidates.map((c) => c.fixtureId)).size;

        let targetLegs: number;
        if (currentSettings.fillUpEventMaxLegs && resolveTournamentScope(currentSettings)) {
            targetLegs = Math.min(uniqueFixtureCount, currentSettings.maxLegs);
        } else {
            targetLegs = strategyTargetLegs(currentSettings.strategy, minLegsToUse, maxLegsToUse);
        }

        // Strategy decides which candidates a slip may use (Favorites → shortest prices, …)
        const slipPool = strategyPool(currentSettings.strategy, availableCandidates, Math.max(targetLegs, minLegsToUse), {
            minOdds: currentSettings.minOdds,
            maxOdds: currentSettings.maxOdds,
        });

        // Helper to check mixing compatibility
        const isCompatible = (newCand: any, currentSelections: any[]) => {
            if (currentSelections.length === 0) return true;
            
            const hasEsport = currentSelections.some(s => isEsport(s.sportSlug));
            const newIsEsport = isEsport(newCand.sportSlug);

            // Cannot mix esport with non-esport
            if (hasEsport && !newIsEsport) return false;
            if (!hasEsport && newIsEsport) return false;

            return true;
        };

        const rotN = Math.max(1, slipPool.length);
        const maxPickAttempts = Math.max(100, rotN * 4);

        let selections: any[] = [];
        let pickAttempts = 0;
        while (pickAttempts < maxPickAttempts) {
          selections = buildSlipRandomized(slipPool, targetLegs, isCompatible);
          if (selections.length < minLegsToUse) {
            pickAttempts++;
            continue;
          }
          const sigTry = slipSignature(selections.map((s) => s.outcomeId));
          if (!placedSlipSignatures.has(sigTry)) break;
          pickAttempts++;
        }

        if (selections.length < minLegsToUse) {
            const capped = candidates.length - availableCandidates.length;
            addLog(
              t(`Kein Schein mit ${minLegsToUse} verschiedenen Spielen möglich.`, `No slip with ${minLegsToUse} different events possible.`) +
                (capped > 0 ? ` ${t(`${capped} Tipps haben schon genug Scheine.`, `${capped} picks already have enough slips.`)}` : ''),
              'warning'
            );
            useAutoBetStore.getState().bumpSkipped(1);
            consecutiveFailures++;
            await new Promise(r => setTimeout(r, 1000));
            continue;
        }

        const slipSig = slipSignature(selections.map((s) => s.outcomeId));
        if (placedSlipSignatures.has(slipSig)) {
            addLog(t('Alle gefundenen Kombinationen sind schon gesetzt.', 'All combinations found are already placed.'), 'warning');
            consecutiveFailures++;
            await new Promise((r) => setTimeout(r, 400));
            continue;
        }

        // 6. Place Bet — kein #n/max bei „Placing“ (Zählung erst nach API-Erfolg, sonst irreführend)
        const totalOdds = selections.reduce((acc, s) => acc * s.odds, 1);

        const outcomeIds = selections.map(s => s.outcomeId);
        const identifier = generateUUID();

        // Stake Shield Logic
        let stakeShieldEnabled = false;
        let stakeShieldProtectionLevel = undefined;
        let stakeShieldOfferOdds = undefined;
        
        if (currentSettings.stakeShield?.enabled) {
            const isStrict = currentSettings.stakeShield.strictMode;

            // 1. Strict Mode Check: No Live Games
            if (isStrict) {
                const hasLiveLegs = selections.some(s => s.isLive);
                if (hasLiveLegs) {
                    addLog(t('Schein ausgelassen: Stake Shield gibt es nicht für laufende Spiele.', 'Slip skipped: Stake Shield is not available for live events.'), 'warning');
                    useAutoBetStore.getState().bumpSkipped(1);
                    consecutiveFailures++;
                    continue; // Skip this bet
                }
            }

            try {
                // 2. Check if eligible (multi bet required)
                if (selections.length < 3) { // Usually requires 3+ legs
                     const msg = t(`Stake Shield braucht mindestens 3 Tipps, hier sind es ${selections.length}.`, `Stake Shield needs at least 3 legs, this slip has ${selections.length}.`);
                     if (isStrict) {
                        addLog(`${msg} ${t('Schein ausgelassen.', 'Slip skipped.')}`, 'warning');
                        useAutoBetStore.getState().bumpSkipped(1);
                        consecutiveFailures++;
                        continue;
                     } else {
                        addLog(`${msg} ${t('Der Schein läuft ohne Shield.', 'The slip goes without shield.')}`, 'warning');
                     }
                     // Proceed without Shield (if not strict)
                } else {
                    // 3. Fetch Offers
                    const shieldOutcomes = selections.map(s => ({
                        outcomeId: s.outcomeId,
                        betType: 'sports'
                    }));

                    const shieldRes = await StakeApi.query<any>(Queries.StakeShieldOffers, {
                        outcomes: shieldOutcomes
                    });

                    if (shieldRes.data?.stakeShieldOffers?.offers) {
                        const offers = shieldRes.data.stakeShieldOffers.offers;
                        const desiredLegs = currentSettings.stakeShield.legsThatCanLose;
                        
                        // Find the highest available protection that is less than or equal to the desired protection
                        // Sort descending by legsThatCanLose (handle missing field gracefully)
                        const sortedOffers = offers.sort((a: any, b: any) => (b.legsThatCanLose || 0) - (a.legsThatCanLose || 0));
                        
                        const bestOffer = sortedOffers.find((o: any) => (o.legsThatCanLose || 0) <= desiredLegs);
                        
                        if (bestOffer && bestOffer.legsThatCanLose !== undefined) {
                            stakeShieldEnabled = true;
                            stakeShieldProtectionLevel = bestOffer.legsThatCanLose;
                            stakeShieldOfferOdds = bestOffer.offerOdds;
                            addLog(t(`Stake Shield: ${bestOffer.legsThatCanLose} ${bestOffer.legsThatCanLose === 1 ? 'Tipp darf' : 'Tipps dürfen'} verlieren, neue Quote ${formatTimes(bestOffer.offerOdds)}`, `Stake Shield: ${bestOffer.legsThatCanLose} ${bestOffer.legsThatCanLose === 1 ? 'leg' : 'legs'} may lose, new odds ${formatTimes(bestOffer.offerOdds)}`), 'info');
                        } else {
                            const msg = t('Für diesen Schein bietet Stake kein passendes Shield an.', 'Stake offers no matching shield for this slip.');
                            if (isStrict) {
                                addLog(`${msg} ${t('Schein ausgelassen.', 'Slip skipped.')}`, 'warning');
                                consecutiveFailures++;
                                continue;
                            } else {
                                addLog(`${msg} ${t('Der Schein läuft ohne Shield.', 'The slip goes without shield.')}`, 'warning');
                            }
                        }
                    } else {
                         const msg = t('Für diesen Schein bietet Stake kein Shield an.', 'Stake offers no shield for this slip.');
                         if (isStrict) {
                            addLog(`${msg} ${t('Schein ausgelassen.', 'Slip skipped.')}`, 'warning');
                            consecutiveFailures++;
                            continue;
                         } else {
                            addLog(`${msg} ${t('Der Schein läuft ohne Shield.', 'The slip goes without shield.')}`, 'warning');
                         }
                    }
                }
            } catch (shieldErr: any) {
                const msg = `${t('Shield-Angebote nicht geladen', 'Shield offers not loaded')} (${shieldErr.message}).`;
                if (isStrict) {
                    addLog(`${msg} ${t('Schein ausgelassen.', 'Slip skipped.')}`, 'warning');
                    consecutiveFailures++;
                    continue;
                } else {
                    addLog(`${msg} ${t('Der Schein läuft ohne Shield.', 'The slip goes without shield.')}`, 'warning');
                }
            }
        }

        // Stake per slip (N7): fixed, % of balance, or fractional Kelly from own results
        const slipOddsForStake = stakeShieldEnabled && stakeShieldOfferOdds ? stakeShieldOfferOdds : totalOdds;
        if (currentSettings.stakeMode === 'kelly' && calibrationCache == null) {
            calibrationCache = calibrationRows(
              filterEntries(Object.values(useBetJournalStore.getState().entries), {
                source: 'autobet',
                sinceMs: Date.now() - 90 * 86_400_000,
              })
            );
        }
        const sizing = sizeStakeUsd(currentSettings, {
            slipOdds: slipOddsForStake,
            balanceUsd: localAvailableBalance * loopExchangeRate,
            calibration: currentSettings.stakeMode === 'kelly' ? calibrationFor(calibrationCache ?? [], slipOddsForStake) : null,
        });
        const slipStakeUsd = sizing.stakeUsd;
        if (!(slipStakeUsd > 0)) {
            addLog(`${t('Schein ausgelassen', 'Slip skipped')}: ${sizing.note || t('Einsatz ist 0', 'stake is 0')}.`, 'warning');
            useAutoBetStore.getState().bumpSkipped(1);
            consecutiveFailures++;
            continue;
        }
        const loopCryptoAmount = parseFloat((slipStakeUsd / loopExchangeRate).toFixed(8));
        if (sizing.note) addLog(`${t('Einsatz', 'Stake')} ${formatUsd(slipStakeUsd)} (${sizing.note})`, 'info');
        if (slipStakeUsd !== minStakeUsd) {
            if (localAvailableBalance < loopCryptoAmount) {
                addLog(noMoney(currentSettings.currency, localAvailableBalance * loopExchangeRate, slipStakeUsd), 'error');
                stop();
                return;
            }
            const sizedLimitReason = limitReason(currentSettings, slipStakeUsd);
            if (sizedLimitReason) {
                addLog(`${sizedLimitReason} ${t('AutoBet stoppt.', 'AutoBet stops.')}`, 'warning');
                stop();
                return;
            }
        }

        // Während Shield und Einsatz geprüft wurden, kann „Stoppen“ gedrückt worden sein.
        if (!active()) return;

        if (isDryRun) {
            placedBetsCount.current += 1;
            localAvailableBalance -= loopCryptoAmount;
            consecutiveFailures = 0;
            useAutoBetStore.getState().bumpPlaced(slipStakeUsd);
            placedSlipSignatures.add(slipSignature(outcomeIds));
            addToExposure(outcomeCounts, outcomeIds.map(String));
            const legsText = selections
              .map((s) => `${String(s.fixtureName || '').slice(0, 40)}: ${s.outcomeName} ${formatTimes(Number(s.odds))}`)
              .join(' | ');
            addLog(
              `${t('Übung', 'Practice')} ${placedBetsCount.current}/${maxBets}: ${t('Quote', 'odds')} ${formatTimes(stakeShieldEnabled && stakeShieldOfferOdds ? stakeShieldOfferOdds : totalOdds)}${stakeShieldEnabled ? ' (Shield)' : ''}, ${legsText}`,
              'success'
            );
            await new Promise((r) => setTimeout(r, 150));
            continue;
        }

        const journalBase: Omit<BetJournalEntry, 'id' | 'totalOdds' | 'shield'> = {
            source: 'autobet',
            createdAt: Date.now(),
            profile: useProfilesStore.getState().lastLoaded.autobet,
            strategy: currentSettings.strategy,
            sport: (() => {
              const slugs = [...new Set(selections.map((s) => String(s.sportSlug || '')).filter(Boolean))];
              return slugs.length === 1 ? slugs[0] : slugs.length > 1 ? 'mixed' : undefined;
            })(),
            gameType: currentSettings.gameType,
            legs: selections.length,
            live: selections.some((s) => !!s.isLive),
            currency: currentSettings.currency,
            amount: loopCryptoAmount,
            stakeUsd: slipStakeUsd,
            result: 'pending',
        };

        try {
            const betVariables: any = {
                amount: loopCryptoAmount,
                currency: currentSettings.currency,
                outcomeIds: outcomeIds.map(id => id.toString()),
                betType: 'sports',
                oddsChange: currentSettings.oddsChange === 'none' ? 'none' : 'any',
                identifier: identifier
            };

            if (stakeShieldEnabled) {
                betVariables.stakeShieldEnabled = true;
                betVariables.stakeShieldProtectionLevel = stakeShieldProtectionLevel;
                betVariables.stakeShieldOfferOdds = stakeShieldOfferOdds;
            }

            const betRes = await placeSportBetWithPolicy(betVariables, { maxAttempts: 2 });

            let betPlaced = false;
            let betId = '';

            if (betRes.bet) {
                betPlaced = true;
                betId = betRes.bet.id;
                const betToAdd = { ...betRes.bet };
                if (stakeShieldEnabled && stakeShieldOfferOdds != null) {
                    betToAdd.adjustments = { payoutMultiplier: stakeShieldOfferOdds };
                    setShieldOdds(betId, stakeShieldOfferOdds);
                }
                addActiveBet(betToAdd);
            }

            if (betPlaced) {
                placedBetsCount.current += 1;
                localAvailableBalance -= loopCryptoAmount; // Deduct locally
                consecutiveFailures = 0; // Reset failure count
                useAutoBetStore.getState().bumpPlaced(slipStakeUsd);
                addDailyStakeUsd(slipStakeUsd);
                if (betId) {
                    sessionBetIdsRef.current.add(String(betId));
                    recordPlacedBet({
                        ...journalBase,
                        id: String(betId),
                        totalOdds: stakeShieldEnabled && stakeShieldOfferOdds ? stakeShieldOfferOdds : totalOdds,
                        shield: stakeShieldEnabled,
                    });
                }
                addLog(slipText(fillUpActive ? `${placedBetsCount.current}` : `${placedBetsCount.current}/${maxBets}`, selections.length, stakeShieldEnabled && stakeShieldOfferOdds ? stakeShieldOfferOdds : totalOdds, slipStakeUsd), 'success');
                placedSlipSignatures.add(slipSignature(outcomeIds));
                addToExposure(outcomeCounts, outcomeIds.map(String));
                
                // === Cover with Shield Logic ===
                const coverLimitReason = currentSettings.coverWithShield
                    ? limitReason(currentSettings, slipStakeUsd)
                    : null;
                if (coverLimitReason) {
                    addLog(`${t('Ohne zweiten Schein', 'No second slip')}: ${coverLimitReason}`, 'warning');
                }
                if (currentSettings.coverWithShield && betPlaced && !coverLimitReason) {
                     try {
                        // 1. Fetch Offers for the SAME selections
                        const shieldOutcomes = selections.map(s => ({
                            outcomeId: s.outcomeId,
                            betType: 'sports'
                        }));
                        
                        const shieldRes = await StakeApi.query<any>(Queries.StakeShieldOffers, {
                            outcomes: shieldOutcomes
                        });
                        
                        let coverShieldEnabled = false;
                        let coverShieldProtectionLevel = undefined;
                        let coverShieldOfferOdds = undefined;
                        
                        if (shieldRes.data?.stakeShieldOffers?.offers) {
                            const offers = shieldRes.data.stakeShieldOffers.offers;
                            // Default to max protection if not specified, or use same settings as main shield
                            const desiredLegs = currentSettings.stakeShield?.legsThatCanLose || 1;
                            const sortedOffers = offers.sort((a: any, b: any) => (b.legsThatCanLose || 0) - (a.legsThatCanLose || 0));
                            const bestOffer = sortedOffers.find((o: any) => (o.legsThatCanLose || 0) <= desiredLegs);
                            
                            if (bestOffer) {
                                coverShieldEnabled = true;
                                coverShieldProtectionLevel = bestOffer.legsThatCanLose;
                                coverShieldOfferOdds = bestOffer.offerOdds;
                            }
                        }
                        
                        if (coverShieldEnabled && active()) {
                            const coverIdentifier = generateUUID();
                            const coverBetVariables = {
                                amount: loopCryptoAmount,
                                currency: currentSettings.currency,
                                outcomeIds: outcomeIds.map(id => id.toString()),
                                betType: 'sports',
                                oddsChange: currentSettings.oddsChange === 'none' ? 'none' : 'any',
                                identifier: coverIdentifier,
                                stakeShieldEnabled: true,
                                stakeShieldProtectionLevel: coverShieldProtectionLevel,
                                stakeShieldOfferOdds: coverShieldOfferOdds
                            };
                            
                            const coverRes = await placeSportBetWithPolicy(coverBetVariables, { maxAttempts: 2 });
                            
                            if (coverRes.bet) {
                                const coverBet = coverRes.bet;
                                const coverId = coverBet.id;
                                const coverBetToAdd = { ...coverBet };
                                if (coverShieldOfferOdds != null) {
                                    coverBetToAdd.adjustments = { payoutMultiplier: coverShieldOfferOdds };
                                    setShieldOdds(coverId, coverShieldOfferOdds);
                                }
                                addActiveBet(coverBetToAdd);
                                placedBetsCount.current += 1;
                                localAvailableBalance -= loopCryptoAmount;
                                useAutoBetStore.getState().bumpPlaced(slipStakeUsd);
                                addDailyStakeUsd(slipStakeUsd);
                                if (coverId) {
                                    sessionBetIdsRef.current.add(String(coverId));
                                    recordPlacedBet({
                                        ...journalBase,
                                        id: String(coverId),
                                        totalOdds: coverShieldOfferOdds || totalOdds,
                                        shield: true,
                                    });
                                }
                                addLog(`${slipText(`${placedBetsCount.current}`, selections.length, coverShieldOfferOdds || totalOdds, slipStakeUsd)} (Shield)`, 'success');
                            } else {
                                addLog(t('Der zweite Schein mit Shield wurde nicht angenommen.', 'The second slip with shield was not accepted.'), 'warning');
                            }
                        } else if (!coverShieldEnabled) {
                            addLog(t('Für den zweiten Schein bietet Stake kein Shield an.', 'Stake offers no shield for the second slip.'), 'warning');
                        }
                        
                     } catch (coverErr: any) {
                         // User requested to simply skip if it fails, so we log as warning and continue
                         addLog(`${t('Ohne zweiten Schein', 'No second slip')}: ${coverErr.message}`, 'warning');
                     }
                }
                // ==============================

                await new Promise((r) => setTimeout(r, 250));
            } else {
                addLog(t('Stake hat den Schein nicht angenommen.', 'Stake did not accept the slip.'), 'error');
                console.error('Bet placement response:', betRes);
                consecutiveFailures++;
                await new Promise(r => setTimeout(r, 2000));
            }

        } catch (err: any) {
            const rawMsg = String(err?.message || err || '');
            const msg = rawMsg.toLowerCase();
            const isSameBetCooldown =
              msg.includes('same bet') ||
              (msg.includes('wait') && msg.includes('5') && msg.includes('second'));
            if (isSameBetCooldown) {
              addLog(t('Stake nimmt dieselbe Wette nicht so schnell hintereinander an. Weiter in 5 s.', 'Stake does not take the same bet again that quickly. Continuing in 5 s.'), 'warning');
              consecutiveFailures++;
              await new Promise((r) => setTimeout(r, 5000));
              continue;
            }
            const isActiveLimit = isActiveSportBetsLimitError(msg);
            if (isActiveLimit) {
                const currentSettings = useAutoBetStore.getState().settings;
                if (currentSettings.fillUp) {
                    addLog(t(`${ACTIVE_SPORT_BETS_MAX_TOTAL} Scheine sind offen. Nächster Versuch in 1 bis 3 min.`, `${ACTIVE_SPORT_BETS_MAX_TOTAL} slips are open. Next try in 1 to 3 min.`), 'warning');
                    nextScanMs = 60000 + Math.random() * 120000;
                    return;
                } else {
                    addLog(t(`${ACTIVE_SPORT_BETS_MAX_TOTAL} Scheine sind offen, mehr erlaubt Stake nicht. AutoBet stoppt.`, `${ACTIVE_SPORT_BETS_MAX_TOTAL} slips are open, Stake allows no more. AutoBet stops.`), 'error');
                    stop();
                    return;
                }
            }
            addLog(`${t('Schein nicht gesetzt', 'Slip not placed')}: ${rawMsg}`, 'error');
            consecutiveFailures++;
            await new Promise((r) => setTimeout(r, 2000));
        }
      }
      
      // If we finished the loop because we reached the target
      if (placedBetsCount.current >= settings.numberOfBets && (!settings.fillUp || settings.dryRun)) {
          addLog(t(`${settings.numberOfBets} Scheine gesetzt, fertig.`, `${settings.numberOfBets} slips placed, done.`), 'success');
          stop();
          return; // Stop the cycle
      }

    } catch (err: any) {
      addLog(`${t('Suchlauf abgebrochen', 'Scan aborted')}: ${err.message}`, 'error');
      console.error(err);
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      // Nach Stoppen und schnellem Neustart geht es gleich mit dem neuen Lauf weiter.
      if (useAutoBetStore.getState().isRunning) timeoutRef.current = setTimeout(processAutoBet, active() ? nextScanMs : 0);
    }
  }, [addLog, stop, addActiveBet, updateHeartbeat]);

  useEffect(() => {
    if (isRunning && !processingRef.current) {
      processAutoBet();
    }
    
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [isRunning, processAutoBet]); // Re-run if isRunning changes (to start)

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      processingRef.current = false;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return { isProcessing, processAutoBet };
}
