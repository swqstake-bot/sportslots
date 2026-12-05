import { useEffect, useRef, useState, useCallback } from 'react';
import { useAutoBetStore } from '../store/autoBetStore';
import { useUserStore } from '../store/userStore';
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

export function useAutoBetEngine() {
  const { isRunning, addLog, addRuntimeLog, stop, updateHeartbeat } = useAutoBetStore();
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

  // Reset count when starting
  useEffect(() => {
    if (isRunning) {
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
    let scheduledActiveLimitRetry = false;

    const tournamentParsed = resolveTournamentScope(settings);
    const startParts = [
      `Sport setting: ${settings.sportSlug}`,
      `GameType: ${settings.gameType}`,
      `Strategie: ${settings.strategy}`,
    ];
    if (tournamentParsed) {
      startParts.push(
        `Turnier: /sports/${tournamentParsed.sport}/${tournamentParsed.category}/${tournamentParsed.tournament}`
      );
    }
    if (tournamentParsed && settings.fillUpEventMaxLegs) {
      startParts.push('Event fill mode: max. Legs pro Turnier (Max Legs als Obergrenze)');
    }
    if (settings.fillUp) {
      startParts.push(`Fill-Up: bis ${ACTIVE_SPORT_BETS_MAX_TOTAL} aktive Wetten`);
    }
    const kickoffLog = formatKickoffWindowLog(settings);
    if (kickoffLog) startParts.push(kickoffLog);
    addLog(`Starting AutoBet cycle… (${startParts.join(' · ')})`, 'info');
    updateHeartbeat();
    const kickoffBounds = getKickoffWindowBounds(settings);

    if (placedBetsCount.current >= settings.numberOfBets && (!settings.fillUp || settings.dryRun)) {
      addLog(`Target number of bets reached (${settings.numberOfBets}). Stopping.`, 'success');
      stop();
      processingRef.current = false;
      setIsProcessing(false);
      return;
    }

    try {
      // 00. Once per run: check that Stake still accepts our sports queries.
      if (!schemaCheckedRef.current) {
        schemaCheckedRef.current = true;
        const schema = await checkSportsSchema(currentUser.name);
        if (schema.problems.length > 0) {
          for (const p of schema.problems) addLog(`Stake API changed: ${p}`, 'error');
          addLog('AutoBet stopped: the app needs an update for this Stake change (see errors above).', 'error');
          stop();
          return;
        }
        if (schema.warnings.length > 0) {
          addLog(`API check skipped some queries (${schema.warnings.length}): ${schema.warnings[0].slice(0, 160)}`, 'warning');
        } else {
          addLog('Stake API check OK.', 'info');
        }
      }
      if (settings.dryRun) {
        addLog('DRY RUN: slips are built and logged but NOT placed.', 'warning');
      }

      // 0. Fetch Currency Rates (for USD conversion) with retry
      let ratesMap: Record<string, number> = {};
      let fxFetchSuccess = false;
      const maxFxRetries = 3;
      const needsCurrency = settings.currency.toLowerCase() !== 'usd';
      
      for (let attempt = 1; attempt <= maxFxRetries; attempt++) {
        try {
          const rates = await fetchCurrencyRates('');
          if (rates && typeof rates === 'object' && Object.keys(rates).length > 0) {
            ratesMap = rates;
            fxFetchSuccess = true;
            break;
          } else if (needsCurrency) {
            // Treat falsy/empty rates like failure for non-USD
            throw new Error('Received falsy or empty rates');
          }
        } catch (err) {
          console.warn(`Failed to fetch currency rates (attempt ${attempt}/${maxFxRetries})`, err);
          if (attempt < maxFxRetries && needsCurrency) {
            const backoffMs = 2000 * Math.pow(2, attempt - 1);
            addLog(`Currency rates fetch failed (attempt ${attempt}/${maxFxRetries}). Retrying in ${backoffMs}ms...`, 'warning');
            await new Promise(resolve => setTimeout(resolve, backoffMs));
          }
        }
      }
      
      if (!fxFetchSuccess && needsCurrency) {
        addLog(`CRITICAL: Failed to fetch currency rates after ${maxFxRetries} attempts. Stopping for safety.`, 'error');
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
            const eventFillNote =
              tournamentParsed && settings.fillUpEventMaxLegs ? ' · Event fill mode bleibt aktiv' : '';
            addLog(
              `Active bets limit (${ACTIVE_SPORT_BETS_MAX_TOTAL}) reached. Fill Up: Pause ${Math.round(waitMs / 60000)} min, dann erneut scannen.${eventFillNote}`,
              'warning'
            );
            processingRef.current = false;
            setIsProcessing(false);
            
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(processAutoBet, waitMs);
            return;
        } else {
            addLog(`Active bets limit (${ACTIVE_SPORT_BETS_MAX_TOTAL}) reached. Cannot place more bets until some settle.`, 'error');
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
      const cycleRisk = riskLimitStopReason(settings, {
        sessionNetUsd: sessionNetUsd(sessionBetIdsRef.current, getFinishedSportBetsSnapshot(), toUsdAmount).netUsd,
        sessionInvestedUsd: useAutoBetStore.getState().investedUsd,
        dailyStakedUsd: readDailyStakeUsd(),
        nextStakeUsd: 0,
      });
      if (cycleRisk) {
        addLog(`${cycleRisk} Stopping AutoBet.`, 'warning');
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
             addLog(`Exchange Rate: 1 ${settings.currency.toUpperCase()} = $${initialExchangeRate.toFixed(2)}`, 'info');
         } else {
             addLog(`CRITICAL: Exchange rate missing for ${settings.currency}. Stopping.`, 'error');
             stop();
             return;
         }
      }

      const initialCryptoAmount = parseFloat((settings.amount / initialExchangeRate).toFixed(8));
      
      if (currentBalance < initialCryptoAmount) {
        addLog(`Insufficient balance: ${currentBalance} ${settings.currency} < ${initialCryptoAmount} (${settings.amount} USD)`, 'error');
        stop();
        return;
      }

      // If we are in fillUp mode and we've reached the target number of bets for this session, 
      // but NOT the global 150 limit, we should technically pause or stop?
      // No, user said: "Wenn nicht füllt er wieder auf, also quasi nicht anzahl an wetten sondern 'fill up'"
      // So if fillUp is ON, we ignore 'numberOfBets' setting essentially, or we treat numberOfBets as "bets per batch"?
      // The user instruction implies: "Keep betting until 150 active bets is reached".
      // So we should probably ignore `placedBetsCount` check if fillUp is active, OR user sets a high number.
      // Let's assume numberOfBets is still a safety cap per run, but for fillUp we might want to override it?
      // For now, let's stick to the logic: if 150 limit is NOT reached, we continue.
      
      if (!tournamentParsed && settings.eventTournamentUrl?.trim()) {
        addLog('Invalid Event URL: paste a Stake link containing /sports/{sport}/{category}/{tournament}', 'error');
        stop();
        processingRef.current = false;
        setIsProcessing(false);
        return;
      }

      // 2. Determine Sports to Scan
      let sportsToScan: { name: string; slug: string; type?: string }[] = [];

      if (tournamentParsed) {
        sportsToScan = [{ name: tournamentParsed.tournament, slug: tournamentParsed.sport }];
        addLog(
          `Lade Turnier: /sports/${tournamentParsed.sport}/${tournamentParsed.category}/${tournamentParsed.tournament}` +
            (settings.fillUpEventMaxLegs ? ' · Event fill mode aktiv' : ''),
          'info'
        );
      } else if (settings.sportSlug === 'starting_soon') {
        // "Starting Soon" uses a single mixed query, so we create a dummy "sport" entry to trigger the loop once
        sportsToScan = [{ name: 'Starting Soon', slug: 'starting_soon' }];
        addLog('Scanning "Starting Soon" fixtures (Mixed Sports)...', 'info');
      } else if (settings.sportSlug && settings.sportSlug !== 'all') {
        sportsToScan = [{ name: settings.sportSlug, slug: settings.sportSlug }];
        addLog(`Targeting specific sport: ${settings.sportSlug}`, 'info');
      } else {
        // Fetch Top Sports (Standard "All" behavior)
        // Force 'upcoming' if Shield is enabled OR Ignore Live Games is checked
        const forceUpcoming = settings.stakeShield?.enabled || settings.ignoreLiveGames;
        
        if (settings.stakeShield?.enabled && settings.gameType === 'live') {
             addLog('Stake Shield enabled: Switching to "Upcoming" games only (Shield not supported on Live).', 'warning');
        } else if (settings.ignoreLiveGames && settings.gameType === 'live') {
             addLog('Ignore Live Games enabled: Switching to "Upcoming" games only.', 'warning');
        }
        
        const typeParam = forceUpcoming ? 'upcoming' : (settings.gameType === 'live' ? 'live' : 'upcoming'); 
        
        const sportRes = await StakeApi.query<any>(Queries.SportListMenu, {
          type: typeParam,
          limit: 10,
          offset: 0,
          sportType: 'sport'
        });

        if (!sportRes.data?.sportList) {
          throw new Error('Failed to fetch sports list');
        }
        sportsToScan = sportRes.data.sportList.slice(0, 5); // Limit to top 5
        const sportNames = sportsToScan.map(s => s.name).join(', ');
        addLog(`Scanning top sports: ${sportNames}`, 'info');
      }

      const candidates: any[] = [];

      // 3. Fetch Fixtures for each sport
      const marketIncludeKw = parseMarketKeywords(settings.marketIncludeKeywords);
      const marketExcludeKw = parseMarketKeywords(settings.marketExcludeKeywords);
      const outcomeIncludeKw = parseMarketKeywords(settings.outcomeIncludeKeywords);
      const rejections = { status: 0, kickoff: 0, odds: 0, marketStatus: 0, outcomeStatus: 0, noMarkets: 0, marketFilter: 0 };
      let fixturesSeen = 0;
      let consecutiveMarketInactive = 0;

      if (marketIncludeKw.length || marketExcludeKw.length || outcomeIncludeKw.length) {
        addLog(
          `Market filters active — include: [${marketIncludeKw.join(', ') || 'any'}], exclude: [${marketExcludeKw.join(', ') || 'none'}], outcomes: [${outcomeIncludeKw.join(', ') || 'any'}]`,
          'info'
        );
      }

      let tournamentProcessed = false;

      for (const sport of sportsToScan) {
        // Check running state again between fetches
        if (!useAutoBetStore.getState().isRunning) break;

        // Force upcoming if Shield is enabled OR if Ignore Live Games is checked
        const forceUpcoming = settings.stakeShield?.enabled || settings.ignoreLiveGames;
        
        // Determine types to fetch based on settings
        // If forceUpcoming is true, we ONLY fetch 'upcoming'
        // Otherwise we respect the gameType setting (live, upcoming, or all)
        const typesToFetch = forceUpcoming ? ['upcoming'] : (settings.gameType === 'all' ? ['live', 'upcoming'] : [settings.gameType]);

        for (const type of typesToFetch) {
            if (tournamentParsed && tournamentProcessed) continue;
            if (!useAutoBetStore.getState().isRunning) break;
            try {
                let fixtures: any[] = [];

                if (tournamentParsed) {
                    tournamentProcessed = true;
                    const loadTournamentFixtures = async (group: string) => {
                        const map = new Map<string, any>();
                        const apiLimit = clampTournamentFixtureLimit(settings.scanLimit);
                        for (const t of typesToFetch) {
                            const apiType = mapTournamentFixtureListType(t);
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
                                addLog(
                                    `slugTournament not found for ${tournamentParsed.sport}/${tournamentParsed.category}/${tournamentParsed.tournament} (API type: ${apiType}, group: ${group})`,
                                    'warning'
                                );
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
                        addLog('Tournament: no fixtures with group "main", retrying with "threeway"...', 'warning');
                        fixtures = await loadTournamentFixtures('threeway');
                    }
                    addLog(
                        `Tournament fixtures: ${fixtures.length} (API: ${typesToFetch.map(mapTournamentFixtureListType).join(', ')}, limit ≤${TOURNAMENT_FIXTURE_LIMIT_CAP})`,
                        'info'
                    );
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
                // addLog(`Found ${fixtures.length} fixtures for ${sport.name} (${type})`, 'info');
                
                // 4. Extract Candidates (Outcomes)
                for (const fixture of fixtures) {
                if (!useAutoBetStore.getState().isRunning) break;
                // If we hit too many inactive markets, we might want to break early and re-fetch (or just let it continue)
                if (consecutiveMarketInactive > 10) {
                     addLog(`Too many consecutive inactive markets (>10). Stopping current scan to refresh fixtures.`, 'warning');
                     break; // Break fixture loop
                }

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
                if (!tournamentParsed && settings.eventFilter && settings.eventFilter.trim().length > 0) {
                    const filterText = settings.eventFilter.toLowerCase();
                    const fixtureName = (fixture.name || '').toLowerCase();
                    const tournamentName = (fixture.tournament?.name || '').toLowerCase();
                    const categoryName = (fixture.tournament?.category?.name || '').toLowerCase();
                    
                    // Check if any of the names contain the filter text
                    const matches = fixtureName.includes(filterText) || 
                                  tournamentName.includes(filterText) || 
                                  categoryName.includes(filterText);
                                  
                    if (!matches) continue;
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
                                consecutiveMarketInactive++; // Increment inactive counter
                                continue;
                            }
                            
                            // Reset counter if we found an active market
                            consecutiveMarketInactive = 0;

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
                                sportSlug: sport.slug, // Track sport slug for mixing validation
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
                }
                
                if (candidates.length > 0) {
                    addLog(`${sport.name} (${type}): Found ${candidates.length} valid candidates.`, 'success');
                } else {
                    // Only log if no candidates found after trying
                    // addLog(`${sport.name} (${type}): No candidates.`, 'info');
                }

            } catch (err: any) {
                console.error(`Error fetching fixtures for ${sport.name} (${type})`, err);
                addLog(`Error scanning ${sport.name} (${type}): ${err.message || 'Unknown error'}`, 'error');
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
        const filterHint =
          rejections.marketFilter > 0 && (marketIncludeKw.length || marketExcludeKw.length || outcomeIncludeKw.length)
            ? ' Hint: Filter rejections high — try clearing Include/Exclude/Outcome fields or MMA prop chips.'
            : '';
        addLog(`No suitable bets found in this scan. Rejections: Status=${rejections.status}, Kickoff=${rejections.kickoff}, Market=${rejections.marketStatus}, Outcome=${rejections.outcomeStatus}, Filter=${rejections.marketFilter}, Odds=${rejections.odds}.${filterHint} Retrying in 30s...`, 'info');
        
        // If we broke due to consecutive inactive markets, we should probably retry sooner?
        // But 30s is fine.
        processingRef.current = false;
        setIsProcessing(false);
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        timeoutRef.current = setTimeout(processAutoBet, 30000);
        return;
      }

      // 5. Select Outcomes and Place Bets (Batch Loop)
      let consecutiveFailures = 0;

      // Use a local balance tracker to prevent overspending before the store updates
      let localAvailableBalance = currentBalance;
      /** Offene + in dieser Session platzierte outcomeId-Kombinationen (nicht erneut wählen). */
      const placedSlipSignatures = sessionSignaturesRef.current;
      const outcomeCounts = outcomeCountsRef.current;

      /** Calibration of own AutoBet results (built once per scan, only for Kelly staking). */
      let calibrationCache: CalibrationRow[] | null = null;

      // Fill-up: place until API account cap; otherwise cap by numberOfBets.
      while (useAutoBetStore.getState().isRunning) {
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
                addLog(`CRITICAL: Exchange rate missing for ${currentSettings.currency}. Stopping.`, 'error');
                stop();
                return;
            }
        }
        
        // Smallest stake this mode can use (fixed amount, or the minimum for % / Kelly); the real stake is sized per slip below.
        const minStakeUsd = minimumStakeUsd(currentSettings);
        const minCryptoAmount = parseFloat((minStakeUsd / loopExchangeRate).toFixed(8));

        // Safety break if we've tried too many times in one scan without success
        if (consecutiveFailures >= 10) {
            addLog(`Too many consecutive failures (${consecutiveFailures}). Re-scanning to get fresh odds/fixtures.`, 'warning');
            break;
        }

        // Check Balance
        if (localAvailableBalance < minCryptoAmount) {
            addLog(`Insufficient balance for next bet: ${localAvailableBalance.toFixed(8)} < ${minCryptoAmount} (${minStakeUsd} USD)`, 'error');
            stop();
            return;
        }

        // Stake limits (session / day) before every bet
        const stakeLimitReason = riskLimitStopReason(currentSettings, {
            sessionNetUsd: 0,
            sessionInvestedUsd: useAutoBetStore.getState().investedUsd,
            dailyStakedUsd: readDailyStakeUsd(),
            nextStakeUsd: minStakeUsd,
        });
        if (stakeLimitReason) {
            addLog(`${stakeLimitReason} Stopping AutoBet.`, 'warning');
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
            addLog(
              maxPerOutcome > 0 && availableCandidates.length < candidates.length
                ? `Could not form a valid bet slip with ${minLegsToUse} unique fixtures (${candidates.length - availableCandidates.length} lines hit the max-slips-per-outcome cap). Retrying selection...`
                : `Could not form a valid bet slip with ${minLegsToUse} unique fixtures. Retrying selection...`,
              'warning'
            );
            useAutoBetStore.getState().bumpSkipped(1);
            consecutiveFailures++;
            await new Promise(r => setTimeout(r, 1000));
            continue;
        }

        const slipSig = slipSignature(selections.map((s) => s.outcomeId));
        if (placedSlipSignatures.has(slipSig)) {
            addLog(
              'Keine noch nicht vergebene Kombination in diesem Scan (Zufallsversuche erschöpft). Nächster Versuch…',
              'warning'
            );
            consecutiveFailures++;
            await new Promise((r) => setTimeout(r, 400));
            continue;
        }

        // 6. Place Bet — kein #n/max bei „Placing“ (Zählung erst nach API-Erfolg, sonst irreführend)
        const totalOdds = selections.reduce((acc, s) => acc * s.odds, 1);
        addLog(
          `Placing bet: ${selections.length} legs, odds ${totalOdds.toFixed(2)}… (session cap ${maxBets})`,
          'info'
        );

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
                    addLog('Skipping bet: Stake Shield unavailable for Live games (Strict Mode).', 'warning');
                    useAutoBetStore.getState().bumpSkipped(1);
                    consecutiveFailures++;
                    continue; // Skip this bet
                }
            }

            try {
                // 2. Check if eligible (multi bet required)
                if (selections.length < 3) { // Usually requires 3+ legs
                     const msg = `Stake Shield skipped: Requires 3+ legs (Current: ${selections.length}).`;
                     if (isStrict) {
                        addLog(`${msg} Skipping bet (Strict Mode).`, 'warning');
                        useAutoBetStore.getState().bumpSkipped(1);
                        consecutiveFailures++;
                        continue;
                     } else {
                        addLog(`${msg} Placing normal bet.`, 'warning');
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
                            addLog(`Stake Shield applied: Protect against ${bestOffer.legsThatCanLose} losses (Desired: ${desiredLegs}). New Odds: ${bestOffer.offerOdds.toFixed(2)}`, 'info');
                        } else {
                            const msg = `Stake Shield unavailable (API mismatch/Quarter Lines). Desired: ${desiredLegs}.`;
                            if (isStrict) {
                                addLog(`${msg} Skipping bet (Strict Mode).`, 'warning');
                                consecutiveFailures++;
                                continue;
                            } else {
                                addLog(`${msg} Placing normal bet.`, 'warning');
                            }
                        }
                    } else {
                         const msg = 'Stake Shield query returned no offers.';
                         if (isStrict) {
                            addLog(`${msg} Skipping bet (Strict Mode).`, 'warning');
                            consecutiveFailures++;
                            continue;
                         } else {
                            addLog(`${msg} Placing normal bet.`, 'warning');
                         }
                    }
                }
            } catch (shieldErr: any) {
                const msg = `Error fetching Stake Shield offers: ${shieldErr.message}.`;
                if (isStrict) {
                    addLog(`${msg} Skipping bet (Strict Mode).`, 'warning');
                    consecutiveFailures++;
                    continue;
                } else {
                    addLog(`${msg} Placing normal bet.`, 'warning');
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
            addLog(`Skipping slip: ${sizing.note || 'stake is 0'}.`, 'warning');
            useAutoBetStore.getState().bumpSkipped(1);
            consecutiveFailures++;
            continue;
        }
        const loopCryptoAmount = parseFloat((slipStakeUsd / loopExchangeRate).toFixed(8));
        if (sizing.note) addLog(`Stake $${slipStakeUsd.toFixed(2)} (${sizing.note})`, 'info');
        if (slipStakeUsd !== minStakeUsd) {
            if (localAvailableBalance < loopCryptoAmount) {
                addLog(`Insufficient balance for this slip: ${localAvailableBalance.toFixed(8)} < ${loopCryptoAmount} (${slipStakeUsd} USD)`, 'error');
                stop();
                return;
            }
            const sizedLimitReason = riskLimitStopReason(currentSettings, {
                sessionNetUsd: 0,
                sessionInvestedUsd: useAutoBetStore.getState().investedUsd,
                dailyStakedUsd: readDailyStakeUsd(),
                nextStakeUsd: slipStakeUsd,
            });
            if (sizedLimitReason) {
                addLog(`${sizedLimitReason} Stopping AutoBet.`, 'warning');
                stop();
                return;
            }
        }

        if (isDryRun) {
            placedBetsCount.current += 1;
            localAvailableBalance -= loopCryptoAmount;
            consecutiveFailures = 0;
            useAutoBetStore.getState().bumpPlaced(slipStakeUsd);
            placedSlipSignatures.add(slipSignature(outcomeIds));
            addToExposure(outcomeCounts, outcomeIds.map(String));
            const legsText = selections
              .map((s) => `${String(s.fixtureName || '').slice(0, 40)}: ${s.outcomeName} @ ${Number(s.odds).toFixed(2)}`)
              .join(' | ');
            addLog(
              `DRY RUN #${placedBetsCount.current}/${maxBets}: ${selections.length} legs, odds ${(stakeShieldEnabled && stakeShieldOfferOdds ? stakeShieldOfferOdds : totalOdds).toFixed(2)}${stakeShieldEnabled ? ' (shield)' : ''} — ${legsText}`,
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
            } else {
                const betData = betRes.bet;
                if (betData) {
                    betPlaced = true;
                    betId = betData.id;
                    const betToAdd = { ...betData };
                    if (stakeShieldEnabled && stakeShieldOfferOdds != null) {
                        betToAdd.adjustments = { payoutMultiplier: stakeShieldOfferOdds };
                        setShieldOdds(betId, stakeShieldOfferOdds);
                    }
                    addActiveBet(betToAdd);
                }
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
                addLog(`Bet #${placedBetsCount.current}/${maxBets} placed successfully — ID: ${betId}`, 'success');
                placedSlipSignatures.add(slipSignature(outcomeIds));
                addToExposure(outcomeCounts, outcomeIds.map(String));
                
                // === Cover with Shield Logic ===
                const coverLimitReason = currentSettings.coverWithShield
                    ? riskLimitStopReason(currentSettings, {
                        sessionNetUsd: 0,
                        sessionInvestedUsd: useAutoBetStore.getState().investedUsd,
                        dailyStakedUsd: readDailyStakeUsd(),
                        nextStakeUsd: slipStakeUsd,
                      })
                    : null;
                if (coverLimitReason) {
                    addLog(`Cover Bet skipped: ${coverLimitReason}`, 'warning');
                }
                if (currentSettings.coverWithShield && betPlaced && !coverLimitReason) {
                     try {
                        addLog('Cover with Shield: Attempting to place duplicate shielded bet...', 'info');
                        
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
                        
                        if (coverShieldEnabled) {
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
                                addLog(
                                  `Bet #${placedBetsCount.current}/${maxBets} placed successfully (Cover Shield) — ID: ${coverId}`,
                                  'success'
                                );
                            } else {
                                addLog('Cover Bet skipped: API returned no bet object (Shield might be unavailable).', 'warning');
                            }
                        } else {
                            addLog('Cover Bet skipped: No valid Stake Shield offer found.', 'warning');
                        }
                        
                     } catch (coverErr: any) {
                         // User requested to simply skip if it fails, so we log as warning and continue
                         addLog(`Cover Bet skipped (Error): ${coverErr.message}`, 'warning');
                     }
                }
                // ==============================

                await new Promise((r) => setTimeout(r, 250));
            } else {
                addLog('Bet placement failed (API returned null or error)', 'error');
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
              addLog('Same-bet (API): neuer Zufalls-Schein – keine identische Kombination erneut.', 'warning');
              continue;
            }
            const isActiveLimit = isActiveSportBetsLimitError(msg);
            if (isActiveLimit) {
                const currentSettings = useAutoBetStore.getState().settings;
                if (currentSettings.fillUp) {
                    addLog(`Active bets limit (${ACTIVE_SPORT_BETS_MAX_TOTAL}, API). Fill Up: Waiting 1–3 min, then re-scanning...`, 'warning');
                    scheduledActiveLimitRetry = true;
                    if (timeoutRef.current) clearTimeout(timeoutRef.current);
                    const delayMs = 60000 + Math.random() * 120000;
                    timeoutRef.current = setTimeout(processAutoBet, delayMs);
                    return;
                } else {
                    addLog(`Active bets limit (${ACTIVE_SPORT_BETS_MAX_TOTAL}) reached. Stopping.`, 'error');
                    stop();
                    return;
                }
            }
            addLog(`Error placing bet: ${err?.message || rawMsg}`, 'error');
            consecutiveFailures++;
            await new Promise((r) => setTimeout(r, 2000));
        }
      }
      
      // If we finished the loop because we reached the target
      if (placedBetsCount.current >= settings.numberOfBets && (!settings.fillUp || settings.dryRun)) {
          addLog(`Target number of bets reached (${settings.numberOfBets}). Stopping.`, 'success');
          stop();
          return; // Stop the cycle
      }

    } catch (err: any) {
      addLog(`Error during AutoBet cycle: ${err.message}`, 'error');
      console.error(err);
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
      if (useAutoBetStore.getState().isRunning && !scheduledActiveLimitRetry) {
        timeoutRef.current = setTimeout(processAutoBet, 30000);
      }
    }
  }, [addLog, stop, addActiveBet, updateHeartbeat]);

  useEffect(() => {
    function onRuntimeEvent(ev: any) {
      const detail = ev?.detail;
      const source = String(detail?.eventSource || '');
      const correlationId = String(detail?.correlationId || detail?.payload?.correlationId || '');
      if (!source) return;
      if (source.includes('sports.placeBet.error')) {
        addRuntimeLog('Sports runtime error event captured.', source, correlationId, 'warning');
      } else if (source.includes('sports.placeBet.success')) {
        addRuntimeLog('Sports runtime success event captured.', source, correlationId, 'info');
      }
    }
    window.addEventListener('sports-runtime-event', onRuntimeEvent);
    return () => window.removeEventListener('sports-runtime-event', onRuntimeEvent);
  }, [addRuntimeLog]);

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
