import { getT } from '../i18n/useT';
import { create } from 'zustand';
import { mergeFinishedBet, type BetJournalEntry, type FinishedBetLike, type UsdRates } from '../utils/betJournal';

/**
 * Bet journal: tags for every bet the app places plus the results of all finished bets,
 * kept per account in IndexedDB (survives restarts and Stake's 300-bet history window).
 */

const DB_NAME = 'swqbot-bet-journal';
const DB_VERSION = 1;
const STORE = 'entries';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB not supported'));
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

type StoredEntry = BetJournalEntry & { key: string; account: string };

async function readAll(account: string): Promise<BetJournalEntry[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    req.onsuccess = () => {
      const rows = (req.result as StoredEntry[]).filter((r) => r.account === account);
      resolve(rows.map(({ key: _key, account: _account, ...entry }) => entry));
    };
    req.onerror = () => reject(req.error);
  });
}

async function writeMany(account: string, entries: BetJournalEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const e of entries) store.put({ ...e, key: `${account}:${e.id}`, account } satisfies StoredEntry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

interface BetJournalState {
  account: string | null;
  loaded: boolean;
  entries: Record<string, BetJournalEntry>;
  error: string | null;
}

export const useBetJournalStore = create<BetJournalState>(() => ({
  account: null,
  loaded: false,
  entries: {},
  error: null,
}));

let loadToken = 0;
/** Tags recorded before the journal finished loading (written once the account is known). */
const pendingTags: BetJournalEntry[] = [];

function persist(entries: BetJournalEntry[]) {
  const { account } = useBetJournalStore.getState();
  if (!account) return;
  void writeMany(account, entries).catch((err) => {
    console.error('Bet journal: save failed', err);
    useBetJournalStore.setState({ error: getT()('Einige Ergebnisse ließen sich nicht sichern.', 'Some results could not be saved.') });
  });
}

/** Loads the journal of an account (call when the signed-in user changes). */
export async function loadBetJournal(account: string): Promise<void> {
  const token = ++loadToken;
  useBetJournalStore.setState({ account, loaded: false, entries: {}, error: null });
  try {
    const rows = await readAll(account);
    if (token !== loadToken) return;
    const entries: Record<string, BetJournalEntry> = {};
    for (const e of rows) entries[e.id] = e;
    const queued = pendingTags.splice(0);
    for (const tag of queued) entries[tag.id] = { ...entries[tag.id], ...tag };
    useBetJournalStore.setState({ entries, loaded: true });
    persist(queued);
  } catch (err) {
    if (token !== loadToken) return;
    console.error('Bet journal: load failed', err);
    useBetJournalStore.setState({ loaded: true, error: getT()('Die gesicherten Ergebnisse ließen sich nicht laden.', 'Saved results could not be loaded.') });
  }
}

/** Records a bet the app just placed (AutoBet / Copy) so its result can be attributed later. */
export function recordPlacedBet(entry: BetJournalEntry): void {
  const state = useBetJournalStore.getState();
  if (!state.loaded || !state.account) {
    pendingTags.push(entry);
    return;
  }
  useBetJournalStore.setState({ entries: { ...state.entries, [entry.id]: entry } });
  persist([entry]);
}

/** Adds results of finished bets (tagged or not). Returns how many entries changed. */
export function applyFinishedBets(bets: FinishedBetLike[], rates: UsdRates): number {
  const state = useBetJournalStore.getState();
  if (!state.loaded || !state.account) return 0;
  const changed: BetJournalEntry[] = [];
  const next = { ...state.entries };
  for (const bet of bets) {
    if (!bet?.id) continue;
    const merged = mergeFinishedBet(next[bet.id], bet, rates);
    if (!merged) continue;
    next[bet.id] = merged;
    changed.push(merged);
  }
  if (changed.length === 0) return 0;
  useBetJournalStore.setState({ entries: next });
  persist(changed);
  return changed.length;
}
