/**
 * Local persistence for saved designs and the in-progress draft.
 * Every read is validated; corrupt, unknown or out-of-catalog data is ignored
 * safely. If localStorage is unavailable (private mode, blocked storage), the
 * functions keep working in memory and `isStorageAvailable()` returns false.
 * The same happens when a write fails later in the visit (for example when
 * storage is full): the session switches to memory so what was just written can
 * still be read back.
 */
import { useSyncExternalStore } from 'react';
import type { DraftSelection, SavedDesign } from '../types/catalog';
import { sanitizeSelection } from './resolveDesign';

export const SAVED_KEY = 'jvnf.v1.savedDesigns';
export const DRAFT_KEY = 'jvnf.v1.draft';
const CHANGE_EVENT = 'jvnf:storage-change';
const KEYS = [SAVED_KEY, DRAFT_KEY] as const;
const SAVED_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

const memory = new Map<string, string>();
let storageOk: boolean | undefined;

export function isStorageAvailable(): boolean {
  if (storageOk !== undefined) return storageOk;
  try {
    const probe = '__jvnf_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    storageOk = true;
  } catch {
    storageOk = false;
  }
  return storageOk;
}

/**
 * Keeps the rest of this visit in memory after localStorage refused a write.
 * What localStorage already holds is copied first, so nothing saved earlier disappears.
 */
function switchToMemory() {
  for (const key of KEYS) {
    if (memory.has(key)) continue;
    try {
      const value = window.localStorage.getItem(key);
      if (value !== null) memory.set(key, value);
    } catch {
      /* unreadable too: start from what memory has */
    }
  }
  storageOk = false;
}

function readRaw(key: string): string | null {
  if (isStorageAvailable()) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      /* fall through to memory */
    }
  }
  return memory.get(key) ?? null;
}

function writeRaw(key: string, value: string | null): boolean {
  let persisted = false;
  if (isStorageAvailable()) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
      persisted = true;
    } catch {
      switchToMemory();
    }
  }
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  notify(key);
  return persisted;
}

function parseJson(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isSavedDesign(value: unknown): value is SavedDesign {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.schemaVersion === 1 &&
    typeof v.id === 'string' &&
    typeof v.personId === 'string' &&
    typeof v.quoteId === 'string' &&
    typeof v.garmentId === 'string' &&
    typeof v.size === 'string' &&
    typeof v.createdAt === 'string' &&
    typeof v.updatedAt === 'string'
  );
}

// ---- change notifications (same tab and other tabs) ----

let cachedSaved: SavedDesign[] | undefined;
const listeners = new Set<() => void>();

/**
 * Only the saved designs have subscribers (useSavedDesigns). Draft writes happen on
 * every choice, so they do not wake them: that would re-render the whole customizer twice.
 */
function notify(key: string) {
  if (key !== SAVED_KEY) return;
  cachedSaved = undefined;
  for (const l of listeners) l();
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* non-browser environment */
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === SAVED_KEY) {
      cachedSaved = undefined;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

// ---- saved designs ----

/** All saved designs, newest first. Records with an unknown shape are dropped. */
export function listSavedDesigns(): SavedDesign[] {
  if (cachedSaved) return cachedSaved;
  const parsed = parseJson(readRaw(SAVED_KEY));
  const list = Array.isArray(parsed) ? parsed.filter(isSavedDesign) : [];
  list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  cachedSaved = list;
  return list;
}

export function getSavedDesign(id: string | undefined | null): SavedDesign | undefined {
  if (!id) return undefined;
  return listSavedDesigns().find((d) => d.id === id);
}

function writeSaved(list: SavedDesign[]): boolean {
  return writeRaw(SAVED_KEY, JSON.stringify(list));
}

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export interface SaveResult {
  design: SavedDesign;
  /** False when the design could only be kept in memory for this session. */
  persisted: boolean;
}

/**
 * Saves a complete selection. Pass an existing id to update that saved design
 * in place; otherwise a new saved design is created.
 */
export function saveDesign(
  selection: { personId: string; quoteId: string; garmentId: string; size: SavedDesign['size'] },
  existingId?: string | null,
): SaveResult {
  const now = new Date().toISOString();
  const list = [...listSavedDesigns()];
  const index = existingId ? list.findIndex((d) => d.id === existingId) : -1;
  let design: SavedDesign;
  if (index >= 0) {
    design = { ...list[index]!, ...selection, updatedAt: now };
    list[index] = design;
  } else {
    design = { id: newId(), schemaVersion: 1, ...selection, createdAt: now, updatedAt: now };
    list.unshift(design);
  }
  const persisted = writeSaved(list);
  return { design, persisted };
}

export function deleteSavedDesign(id: string): SavedDesign | undefined {
  const list = listSavedDesigns();
  const removed = list.find((d) => d.id === id);
  if (!removed) return undefined;
  writeSaved(list.filter((d) => d.id !== id));
  return removed;
}

/** Puts a previously deleted design back (for "Undo"). */
export function restoreSavedDesign(design: SavedDesign): void {
  const list = listSavedDesigns().filter((d) => d.id !== design.id);
  writeSaved([design, ...list]);
}

// ---- draft ----

function readDraftRecord(): Record<string, unknown> | undefined {
  const parsed = parseJson(readRaw(DRAFT_KEY));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
}

export function loadDraft(): DraftSelection {
  const record = readDraftRecord();
  if (!record) return {};
  return sanitizeSelection(record as DraftSelection);
}

/**
 * The saved design that was open when the draft was written, so returning to
 * the customizer later (for example from the header) keeps updating it instead
 * of saving a copy. The caller checks that it still exists.
 */
export function loadDraftSavedId(): string | undefined {
  const savedId = readDraftRecord()?.savedId;
  return typeof savedId === 'string' && SAVED_ID_PATTERN.test(savedId) ? savedId : undefined;
}

export function saveDraft(draft: DraftSelection, savedId?: string): void {
  const clean = sanitizeSelection(draft);
  if (!clean.personId) {
    writeRaw(DRAFT_KEY, null);
    return;
  }
  const record = savedId && SAVED_ID_PATTERN.test(savedId) ? { ...clean, savedId } : clean;
  writeRaw(DRAFT_KEY, JSON.stringify(record));
}

export function clearDraft(): void {
  writeRaw(DRAFT_KEY, null);
}

// ---- React hooks ----

const EMPTY: SavedDesign[] = [];

/** Live list of saved designs (re-renders on save, delete, or changes in another tab). */
export function useSavedDesigns(): SavedDesign[] {
  return useSyncExternalStore(subscribe, listSavedDesigns, () => EMPTY);
}

export function useSavedDesignCount(): number {
  return useSavedDesigns().length;
}

/** Test helper: forget cached state between tests. */
export function __resetStorageForTests(): void {
  memory.clear();
  cachedSaved = undefined;
  storageOk = undefined;
}
