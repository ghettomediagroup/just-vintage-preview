import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAFT_KEY,
  SAVED_KEY,
  __resetStorageForTests,
  deleteSavedDesign,
  getSavedDesign,
  isStorageAvailable,
  listSavedDesigns,
  loadDraft,
  loadDraftSavedId,
  restoreSavedDesign,
  saveDesign,
  saveDraft,
} from '../../src/lib/storage';
import { buildDesignPath, parseDesignParams, serializeDesignParams } from '../../src/lib/designUrl';

const omega = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' as const };

beforeEach(() => {
  window.localStorage.clear();
  __resetStorageForTests();
});

describe('saved designs', () => {
  it('saves, lists, updates and deletes', () => {
    const { design, persisted } = saveDesign(omega);
    expect(persisted).toBe(true);
    expect(listSavedDesigns()).toHaveLength(1);
    expect(getSavedDesign(design.id)?.size).toBe('XL');

    const updated = saveDesign({ ...omega, size: 'L' }, design.id).design;
    expect(updated.id).toBe(design.id);
    expect(listSavedDesigns()).toHaveLength(1);
    expect(getSavedDesign(design.id)?.size).toBe('L');

    const removed = deleteSavedDesign(design.id);
    expect(listSavedDesigns()).toHaveLength(0);
    restoreSavedDesign(removed!);
    expect(listSavedDesigns()).toHaveLength(1);
  });

  it('survives a reload (re-reads localStorage)', () => {
    const { design } = saveDesign(omega);
    __resetStorageForTests();
    expect(getSavedDesign(design.id)?.personId).toBe('edgar-amos-love');
  });

  it('ignores corrupt data', () => {
    window.localStorage.setItem(SAVED_KEY, '{not json');
    expect(listSavedDesigns()).toEqual([]);
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 1 }, null, 'x']));
    __resetStorageForTests();
    expect(listSavedDesigns()).toEqual([]);
  });
});

describe('storage that fails after the first check', () => {
  afterEach(() => vi.restoreAllMocks());

  it('switches the visit to memory when a later write fails, so the saved design can still be read and updated', () => {
    const earlier = saveDesign(omega).design;
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === SAVED_KEY) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      realSetItem.call(this, key, value);
    });
    expect(isStorageAvailable()).toBe(true);

    const { design, persisted } = saveDesign({ ...omega, size: 'M' });
    expect(persisted).toBe(false);
    expect(isStorageAvailable()).toBe(false);
    // Both the design saved earlier (copied from localStorage) and the new one are listed.
    expect(listSavedDesigns().map((d) => d.id).sort()).toEqual([design.id, earlier.id].sort());
    expect(getSavedDesign(design.id)?.size).toBe('M');

    // Updating keeps working in memory and never adds a copy.
    saveDesign({ ...omega, size: 'L' }, design.id);
    expect(listSavedDesigns()).toHaveLength(2);
    expect(getSavedDesign(design.id)?.size).toBe('L');
  });
});

describe('draft', () => {
  it('stores only a sanitized selection', () => {
    saveDraft({ personId: 'nikki-giovanni', quoteId: 'mamie-till-mobley-let-the-people-see', size: 'M' });
    expect(loadDraft()).toEqual({ personId: 'nikki-giovanni', size: 'M' });
    window.localStorage.setItem(DRAFT_KEY, '"oops"');
    expect(loadDraft()).toEqual({});
  });

  it('remembers the saved design it was editing, and only a well-formed id', () => {
    saveDraft({ personId: 'nikki-giovanni', size: 'M' }, 'abc-123');
    expect(loadDraft()).toEqual({ personId: 'nikki-giovanni', size: 'M' });
    expect(loadDraftSavedId()).toBe('abc-123');
    saveDraft({ personId: 'nikki-giovanni', size: 'M' });
    expect(loadDraftSavedId()).toBeUndefined();
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ personId: 'nikki-giovanni', savedId: '<script>' }));
    expect(loadDraftSavedId()).toBeUndefined();
    saveDraft({}, 'abc-123');
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('does not refresh the saved designs list when only the draft changes', () => {
    saveDesign(omega);
    const before = listSavedDesigns();
    saveDraft({ personId: 'nikki-giovanni', size: 'M' });
    saveDraft({ personId: 'bessie-coleman' });
    // Same array: subscribers (the customizer, the header count) are not woken by draft writes.
    expect(listSavedDesigns()).toBe(before);
    saveDesign({ ...omega, size: 'S' });
    expect(listSavedDesigns()).not.toBe(before);
  });
});

describe('design URL', () => {
  it('round-trips a selection', () => {
    const params = serializeDesignParams({ selection: omega, view: 'sleeves', savedId: 'abc-123' });
    const parsed = parseDesignParams(params);
    expect(parsed.selection).toEqual(omega);
    expect(parsed.view).toBe('sleeves');
    expect(parsed.savedId).toBe('abc-123');
  });

  it('drops invalid and incompatible parameters', () => {
    const parsed = parseDesignParams(new URLSearchParams('person=nikki-giovanni&quote=edgar-amos-love-shining-light&color=royal-purple&size=XXXL&view=back'));
    expect(parsed.selection).toEqual({ personId: 'nikki-giovanni' });
    expect(parsed.view).toBe('front');
  });

  it('builds customizer links', () => {
    expect(buildDesignPath({ personId: 'bessie-coleman', quoteId: 'bessie-coleman-air-free-from-prejudices', garmentId: 'spruce' })).toBe(
      '/design?person=bessie-coleman&quote=bessie-coleman-air-free-from-prejudices&color=spruce',
    );
  });
});
