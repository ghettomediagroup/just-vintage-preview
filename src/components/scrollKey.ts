/**
 * Scroll restoration key for <ScrollRestoration getKey>.
 *
 * By default React Router scrolls to the top on every navigation, including
 * changes to the query string only. The customizer keeps its state in the URL
 * (?person=...&quote=...), so every choice would otherwise jump the page back
 * to the top. This key groups consecutive history entries that share a
 * pathname (and hash) into one "visit", so:
 *
 * - query-only changes keep the current scroll position,
 * - a new pathname starts a new visit and scrolls to the top,
 * - a new hash starts a new visit so in-page jump links still scroll,
 * - back and forward restore the position of the visit they return to,
 * - a reload restores the position of the visit it reloads, even after the
 *   customizer has replaced the entry's key (the visit map is kept per tab).
 *
 * React Router gives the first entry of a page load the key "default", so on
 * its own every fresh load in a tab would share one key, and loading /saved
 * after scrolling /design would open /saved at /design's position.
 * ensureInitialHistoryKey gives that entry a key of its own before the router
 * starts; any "default" entry that remains is keyed by its pathname.
 */
import type { Location } from 'react-router';

const STORAGE_KEY = 'jvnf.v1.scrollVisits';
const MAX_REMEMBERED = 200;

let visitByEntry: Map<string, string> | undefined;
let previous: { pathname: string; hash: string; entry: string } | undefined;

function sessionStore(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

function visits(): Map<string, string> {
  if (visitByEntry) return visitByEntry;
  visitByEntry = new Map();
  try {
    const parsed: unknown = JSON.parse(sessionStore()?.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(parsed)) {
      for (const pair of parsed) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
          visitByEntry.set(pair[0], pair[1]);
        }
      }
    }
  } catch {
    // Unreadable or blocked storage: start with an empty map.
  }
  return visitByEntry;
}

function remember(entry: string, visit: string): void {
  const map = visits();
  map.set(entry, visit);
  // Only entries that continue an earlier visit need storing; the rest are their own visit.
  if (entry === visit) return;
  try {
    const stored = [...map].filter(([key, value]) => key !== value).slice(-MAX_REMEMBERED);
    sessionStore()?.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage full or blocked: scroll keys still work for this page load.
  }
}

/** The history entry's own key, with React Router's shared "default" scoped to the path. */
function entryKey(location: Pick<Location, 'key' | 'pathname'>): string {
  return location.key === 'default' ? `default:${location.pathname}` : location.key;
}

export function getScrollKey(location: Location): string {
  const entry = entryKey(location);
  let visit = visits().get(entry);
  if (!visit) {
    const continuesVisit =
      previous !== undefined &&
      previous.entry !== entry &&
      previous.pathname === location.pathname &&
      (location.hash === '' || location.hash === previous.hash);
    visit = continuesVisit ? (visits().get(previous!.entry) ?? previous!.entry) : entry;
    remember(entry, visit);
  }
  previous = { pathname: location.pathname, hash: location.hash, entry };
  return visit;
}

/** A history key in React Router's format (8 base-36 characters). */
function createKey(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
}

/**
 * Gives the current history entry a key of its own when it has none, which is the case
 * for the first entry of a fresh page load. Call it once, before creating the browser
 * router: React Router reads the key from history.state. A reload, or a return to the
 * entry from another site, keeps the key, so its scroll position is restored; a fresh
 * load of any page starts at the top.
 */
export function ensureInitialHistoryKey(win: Window = window): void {
  try {
    const state: unknown = win.history.state;
    const record = state && typeof state === 'object' ? (state as Record<string, unknown>) : {};
    if (typeof record.key === 'string' && record.key) return;
    win.history.replaceState({ ...record, key: createKey() }, '');
  } catch {
    // History is unavailable (for example in some sandboxed frames): keep the default key.
  }
}

/**
 * Test helper: forgets every remembered visit. With keepStorage, only this page load's memory is
 * cleared, as a reload would do, and the visits kept for the tab are read back on next use.
 */
export function __resetScrollKeysForTests({ keepStorage = false }: { keepStorage?: boolean } = {}): void {
  visitByEntry = undefined;
  previous = undefined;
  if (keepStorage) return;
  try {
    sessionStore()?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
