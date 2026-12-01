/**
 * Customizer state: the pure selection rules plus the React hook that keeps
 * the selection, the URL and the local draft in step.
 *
 * Rules (SPEC.md section 8):
 * - Changing the person clears a quote that does not belong to the new person
 *   (via sanitizeSelection), so a stale quote never reaches the preview, URL,
 *   saved designs or summaries.
 * - When a person has exactly one selectable option, it is selected for them.
 * - The garment follows the person's approved default until the shopper picks
 *   a color. A picked color is stored as `garmentId` and survives a change of
 *   person when the new collection offers it; otherwise the new default shows.
 * - Size has no default and is required to save.
 *
 * The URL mirrors the selection with history "replace" so refresh and sharing
 * work. With no design parameters, the in-progress draft is restored, together
 * with the saved design it belongs to (while that design still exists), so
 * saving again updates it instead of making a copy.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type {
  DesignSelection,
  DraftSelection,
  Person,
  PreviewView,
  Quote,
  ResolvedDesign,
  SavedDesign,
  SizeId,
} from '../types/catalog';
import { getPerson, getQuoteOptions, isSizeId } from '../data/catalog';
import { hasDesignParams, parseDesignParams, serializeDesignParams } from './designUrl';
import { resolveDesign, sanitizeSelection } from './resolveDesign';
import {
  clearDraft,
  getSavedDesign,
  isStorageAvailable,
  loadDraft,
  loadDraftSavedId,
  saveDesign,
  saveDraft,
  useSavedDesigns,
} from './storage';
import { completeSelection } from './summary';

// ---------------------------------------------------------------------------
// Quote options
// ---------------------------------------------------------------------------

export interface OrderedQuoteOptions {
  /** Personal quotes and excerpts, the approved-design line first. */
  personal: Quote[];
  /** Organization slogans, always shown in their own labeled group. */
  slogans: Quote[];
}

/** The person's options, grouped and ordered for the quote step. */
export function getOrderedQuoteOptions(person: Person): OrderedQuoteOptions {
  const { personal, slogans } = getQuoteOptions(person);
  const featured = person.featuredQuoteId;
  const ordered = featured
    ? [...personal.filter((q) => q.id === featured), ...personal.filter((q) => q.id !== featured)]
    : personal;
  return { personal: ordered, slogans };
}

/** Every option the shopper may pick for this person, personal quotes first. */
export function getSelectableQuotes(person: Person): Quote[] {
  const { personal, slogans } = getOrderedQuoteOptions(person);
  return [...personal, ...slogans];
}

// ---------------------------------------------------------------------------
// Pure selection rules
// ---------------------------------------------------------------------------

/** Selects the only option automatically when a person has exactly one. */
export function withAutoQuote(selection: DraftSelection): DraftSelection {
  const person = getPerson(selection.personId);
  if (!person || selection.quoteId) return selection;
  const options = getSelectableQuotes(person);
  return options.length === 1 ? { ...selection, quoteId: options[0]!.id } : selection;
}

/** A sanitized selection with the single-option rule applied. */
export function normalizeSelection(selection: DraftSelection): DraftSelection {
  return withAutoQuote(sanitizeSelection(selection));
}

/**
 * Changes the person. A quote that is not compatible with the new person is
 * cleared, a picked color is kept only when the new collection offers it,
 * and the size is kept.
 */
export function choosePerson(selection: DraftSelection, personId: string): DraftSelection {
  const person = getPerson(personId);
  if (!person) return selection;
  if (person.id === selection.personId) return normalizeSelection(selection);
  return normalizeSelection({ ...selection, personId: person.id });
}

/** Picks a quote. Quotes that do not belong to the current person are ignored. */
export function chooseQuote(selection: DraftSelection, quoteId: string): DraftSelection {
  const next = sanitizeSelection({ ...selection, quoteId });
  return next.quoteId === quoteId ? next : normalizeSelection(selection);
}

/** Picks a color. Colors that are not offered for the person's collection are ignored. */
export function chooseGarment(selection: DraftSelection, garmentId: string): DraftSelection {
  const next = sanitizeSelection({ ...selection, garmentId });
  return next.garmentId === garmentId ? withAutoQuote(next) : normalizeSelection(selection);
}

export function chooseSize(selection: DraftSelection, size: SizeId): DraftSelection {
  if (!isSizeId(size)) return normalizeSelection(selection);
  return normalizeSelection({ ...selection, size });
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

export type StepId = 'person' | 'quote' | 'customize';
export const STEP_ORDER: readonly StepId[] = ['person', 'quote', 'customize'];

export type StepStatus = Record<StepId, boolean>;

export function getStepStatus(selection: DraftSelection): StepStatus {
  const design = resolveDesign(selection);
  return {
    person: design !== null,
    quote: Boolean(design?.quote),
    customize: Boolean(design?.size),
  };
}

/** True when every earlier step is complete, so the shopper may open this one. */
export function canOpenStep(step: StepId, status: StepStatus): boolean {
  if (step === 'person') return true;
  if (step === 'quote') return status.person;
  return status.person && status.quote;
}

/** Where to start: the first step that still needs a choice. */
export function initialStep(selection: DraftSelection): StepId {
  const status = getStepStatus(selection);
  if (!status.person) return 'person';
  if (!status.quote) return 'quote';
  return 'customize';
}

/** What is missing before the shopper can leave this step, or null when it is complete. */
export function getStepHint(step: StepId, selection: DraftSelection): string | null {
  const status = getStepStatus(selection);
  const person = getPerson(selection.personId);
  switch (step) {
    case 'person':
      return status.person ? null : 'Choose a person to continue.';
    case 'quote':
      if (!person) return 'Choose a person first.';
      if (status.quote) return null;
      return getSelectableQuotes(person).length === 0
        ? 'No documented quote yet. Choose another person.'
        : 'Choose a quote to continue.';
    case 'customize':
      if (!status.person || !status.quote) return 'Choose a person and a quote first.';
      return status.customize ? null : 'Choose a size to save your design.';
  }
}

// ---------------------------------------------------------------------------
// URL and storage state
// ---------------------------------------------------------------------------

export type DesignNotice = 'saved-missing' | 'saved-outdated';

export interface DesignLocationState {
  selection: DraftSelection;
  view: PreviewView;
  /** The open saved design, when it exists on this device. */
  savedId?: string;
  notice?: DesignNotice;
}

export interface DeriveDeps {
  getSavedDesign: (id: string) => SavedDesign | undefined;
  loadDraft: () => DraftSelection;
  /** The saved design that was open when the draft was written. */
  loadDraftSavedId?: () => string | undefined;
}

const defaultDeps: DeriveDeps = { getSavedDesign: (id) => getSavedDesign(id), loadDraft, loadDraftSavedId };

/**
 * Reads the design state from URL parameters:
 * - person, quote, color and size in the URL win (invalid values are dropped);
 * - otherwise `saved=<id>` loads that saved design;
 * - with no design parameters at all, the in-progress draft is restored, and the
 *   saved design it was editing stays open while it still exists on this device.
 */
export function deriveDesignState(params: URLSearchParams, deps: DeriveDeps = defaultDeps): DesignLocationState {
  const parsed = parseDesignParams(params);
  let saved = parsed.savedId ? deps.getSavedDesign(parsed.savedId) : undefined;
  let selection: DraftSelection;
  let notice: DesignNotice | undefined;

  if (parsed.selection.personId) {
    selection = parsed.selection;
  } else if (saved) {
    selection = sanitizeSelection(saved);
    if (!selection.personId || !selection.quoteId) notice = 'saved-outdated';
  } else if (!hasDesignParams(params)) {
    selection = deps.loadDraft();
    const draftSavedId = selection.personId ? deps.loadDraftSavedId?.() : undefined;
    if (draftSavedId) saved = deps.getSavedDesign(draftSavedId);
  } else {
    selection = {};
  }
  if (parsed.savedId && !saved) notice = 'saved-missing';

  const state: DesignLocationState = { selection: normalizeSelection(selection), view: parsed.view };
  if (saved) state.savedId = saved.id;
  if (notice) state.notice = notice;
  return state;
}

/** The query string (without "?") that represents this state. */
export function serializeDesignState(state: Pick<DesignLocationState, 'selection' | 'view' | 'savedId'>): string {
  return serializeDesignParams({ selection: state.selection, view: state.view, savedId: state.savedId }).toString();
}

function sameSelection(a: DraftSelection, b: DraftSelection): boolean {
  return a.personId === b.personId && a.quoteId === b.quoteId && a.garmentId === b.garmentId && a.size === b.size;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface SaveOutcome {
  design: SavedDesign;
  /** 'created' for a new saved design, 'updated' when an open saved design was overwritten. */
  kind: 'created' | 'updated';
  /** False when storage is blocked and the design lives only in this session. */
  persisted: boolean;
}

export interface DesignStateApi {
  selection: DraftSelection;
  design: ResolvedDesign | null;
  view: PreviewView;
  /** The open saved design's id, while that design still exists in this browser. */
  savedId?: string;
  savedDesign?: SavedDesign;
  /** True when a saved design is open and the current choices differ from it. */
  hasUnsavedChanges: boolean;
  status: StepStatus;
  /** Person, compatible quote, garment and size are all chosen. */
  complete: DesignSelection | null;
  notice?: DesignNotice;
  storageAvailable: boolean;
  selectPerson: (personId: string) => void;
  selectQuote: (quoteId: string) => void;
  selectGarment: (garmentId: string) => void;
  selectSize: (size: SizeId) => void;
  setView: (view: PreviewView) => void;
  /** Saves (or updates the open saved design). Returns null when the design is incomplete. */
  save: (options?: { asNew?: boolean }) => SaveOutcome | null;
  /** Clears every choice and the draft. */
  startOver: () => void;
  dismissNotice: () => void;
}

export function useDesignState(): DesignStateApi {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.toString();
  const [state, setState] = useState<DesignLocationState>(() => deriveDesignState(searchParams));
  /** Always the latest state, so quick successive actions build on each other. */
  const stateRef = useRef(state);
  stateRef.current = state;
  /** The last query string this hook looked at. */
  const seenSearch = useRef(search);
  /** Query strings we asked the router for that it has not reported back yet. */
  const pendingWrites = useRef<string[]>([]);

  const update = useCallback((recipe: (current: DesignLocationState) => DesignLocationState) => {
    const next = recipe(stateRef.current);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
  }, []);

  const target = serializeDesignState(state);
  useEffect(() => {
    if (search !== seenSearch.current) {
      seenSearch.current = search;
      const pending = pendingWrites.current;
      const index = pending.indexOf(search);
      if (index >= 0) {
        // The router caught up with a change we made.
        pending.splice(0, index + 1);
      } else if (search !== serializeDesignState(stateRef.current) && hasDesignParams(new URLSearchParams(search))) {
        // Someone else changed the URL (a link, back or forward): adopt it.
        const next = deriveDesignState(new URLSearchParams(search));
        stateRef.current = next;
        setState(next);
        return;
      }
      // A visit to the bare page while mounted resumes the current design.
    }
    // Mirror the state into the URL with "replace", so choices do not flood history.
    const wanted = serializeDesignState(stateRef.current);
    const pending = pendingWrites.current;
    if (wanted === search || pending[pending.length - 1] === wanted) return;
    pending.push(wanted);
    setSearchParams(new URLSearchParams(wanted), { replace: true, preventScrollReset: true });
  }, [search, target, setSearchParams]);

  const savedDesigns = useSavedDesigns();
  const savedDesign = state.savedId ? savedDesigns.find((d) => d.id === state.savedId) : undefined;

  // Keep the in-progress draft (and the saved design it edits) so a visit without
  // URL parameters can resume it.
  const draftKey = JSON.stringify([state.selection, savedDesign?.id ?? null]);
  useEffect(() => {
    const [selection, savedId] = JSON.parse(draftKey) as [DraftSelection, string | null];
    saveDraft(selection, savedId ?? undefined);
  }, [draftKey]);
  const { selection } = state;
  const design = useMemo(() => resolveDesign(selection), [selection]);
  const status = useMemo(() => getStepStatus(selection), [selection]);
  const complete = completeSelection(design);
  const hasUnsavedChanges = Boolean(
    savedDesign && (!complete || !sameSelection(complete, sanitizeSelection(savedDesign))),
  );

  const changeSelection = useCallback(
    (rule: (selection: DraftSelection) => DraftSelection) =>
      update((current) => {
        const next = rule(current.selection);
        if (sameSelection(next, current.selection) && !current.notice) return current;
        return { selection: next, view: current.view, savedId: current.savedId };
      }),
    [update],
  );

  const selectPerson = useCallback((id: string) => changeSelection((s) => choosePerson(s, id)), [changeSelection]);
  const selectQuote = useCallback((id: string) => changeSelection((s) => chooseQuote(s, id)), [changeSelection]);
  const selectGarment = useCallback((id: string) => changeSelection((s) => chooseGarment(s, id)), [changeSelection]);
  const selectSize = useCallback((size: SizeId) => changeSelection((s) => chooseSize(s, size)), [changeSelection]);

  const setView = useCallback(
    (view: PreviewView) => update((current) => (current.view === view ? current : { ...current, view })),
    [update],
  );

  const save = useCallback(
    (options: { asNew?: boolean } = {}): SaveOutcome | null => {
      const current = stateRef.current;
      const chosen = completeSelection(resolveDesign(current.selection));
      if (!chosen) return null;
      const existingId = options.asNew ? undefined : current.savedId;
      const kind = existingId && getSavedDesign(existingId) ? 'updated' : 'created';
      const { design: saved, persisted } = saveDesign(chosen, existingId);
      update((latest) => ({ selection: latest.selection, view: latest.view, savedId: saved.id }));
      return { design: saved, kind, persisted };
    },
    [update],
  );

  const startOver = useCallback(() => {
    clearDraft();
    update(() => ({ selection: {}, view: 'front' }));
  }, [update]);

  const dismissNotice = useCallback(
    () =>
      update((current) =>
        current.notice ? { selection: current.selection, view: current.view, savedId: current.savedId } : current,
      ),
    [update],
  );

  return {
    selection,
    design,
    view: state.view,
    // A saved design deleted elsewhere (another tab) no longer counts as open.
    savedId: savedDesign ? state.savedId : undefined,
    savedDesign,
    hasUnsavedChanges,
    status,
    complete,
    notice: state.notice,
    storageAvailable: isStorageAvailable(),
    selectPerson,
    selectQuote,
    selectGarment,
    selectSize,
    setView,
    save,
    startOver,
    dismissNotice,
  };
}
