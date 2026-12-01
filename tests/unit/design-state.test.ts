/**
 * Customizer state rules. People are looked up by what they have (one option,
 * several, none) rather than by name where possible, because the catalog keeps
 * growing while research runs.
 */
import { describe, expect, it } from 'vitest';
import { garments, getPersonalQuotes, getPerson, getQuote, isQuoteCompatible, people } from '../../src/data/catalog';
import { resolveDesign } from '../../src/lib/resolveDesign';
import {
  canOpenStep,
  chooseGarment,
  choosePerson,
  chooseQuote,
  chooseSize,
  deriveDesignState,
  getOrderedQuoteOptions,
  getSelectableQuotes,
  getStepHint,
  getStepStatus,
  initialStep,
  normalizeSelection,
  withAutoQuote,
} from '../../src/lib/useDesignState';
import type { DraftSelection, SavedDesign } from '../../src/types/catalog';

const byOptions = (count: (n: number) => boolean) => people.filter((p) => count(getSelectableQuotes(p).length));
const single = byOptions((n) => n === 1);
const none = byOptions((n) => n === 0);
const several = byOptions((n) => n > 1);
const blackHistory = people.filter((p) => p.collection === 'black-history');
const divineNine = people.filter((p) => p.collection === 'divine-nine');
const sharedGarment = garments.find((g) => g.collections.includes('black-history') && g.collections.includes('divine-nine'))!;
const divineNineOnly = garments.find((g) => g.collections.length === 1 && g.collections[0] === 'divine-nine')!;

describe('quote options', () => {
  it('lists personal quotes and excerpts before slogans, with the approved line first', () => {
    for (const person of people) {
      const { personal, slogans } = getOrderedQuoteOptions(person);
      expect(personal.every((q) => q.type !== 'organization-slogan')).toBe(true);
      expect(slogans.every((q) => q.type === 'organization-slogan')).toBe(true);
      expect(getSelectableQuotes(person)).toEqual([...personal, ...slogans]);
      if (person.featuredQuoteId && personal.some((q) => q.id === person.featuredQuoteId)) {
        expect(personal[0]!.id).toBe(person.featuredQuoteId);
      }
      for (const quote of [...personal, ...slogans]) expect(isQuoteCompatible(person, quote)).toBe(true);
    }
  });

  it('offers Sigma Gamma Rho founders the slogan, clearly typed, and never to anyone else', () => {
    const founder = getPerson('mary-lou-allison-gardner-little')!;
    expect(getOrderedQuoteOptions(founder).slogans.map((q) => q.id)).toContain('sigma-gamma-rho-slogan');
    for (const person of people.filter((p) => p.organizationId !== 'sigma-gamma-rho')) {
      expect(getSelectableQuotes(person).map((q) => q.id)).not.toContain('sigma-gamma-rho-slogan');
    }
  });

  it('offers a slogan only as the brief describes: when a founder has no personal quote, or their approved design prints it', () => {
    for (const person of divineNine) {
      const { personal, slogans } = getOrderedQuoteOptions(person);
      for (const slogan of slogans) {
        expect(personal.length === 0 || slogan.id === person.featuredQuoteId, `${person.id} is offered ${slogan.id}`).toBe(true);
      }
      // Founders without a documented personal quote always have their organization line to print.
      if (personal.length === 0) expect(slogans.length, person.id).toBeGreaterThan(0);
    }
    // Edgar Amos Love has documented quotes of his own, so the Omega Psi Phi motto is not offered to him.
    expect(getSelectableQuotes(getPerson('edgar-amos-love')!).map((q) => q.id)).not.toContain('omega-psi-phi-motto');
    expect(chooseQuote({ personId: 'edgar-amos-love' }, 'omega-psi-phi-motto').quoteId).toBeUndefined();
    // A. Langston Taylor's approved design prints the Phi Beta Sigma motto, so it stays beside his own quote.
    const taylor = getOrderedQuoteOptions(getPerson('a-langston-taylor')!);
    expect(taylor.personal.length).toBeGreaterThan(0);
    expect(taylor.slogans.map((q) => q.id)).toEqual(['phi-beta-sigma-motto']);
  });
});

describe('changing the person', () => {
  it('clears a quote that belongs to the previous person', () => {
    const from = people.find((p) => getPersonalQuotes(p.id).length > 0)!;
    const start: DraftSelection = { personId: from.id, quoteId: getPersonalQuotes(from.id)[0]!.id, size: 'L' };
    for (const to of people.filter((p) => p.id !== from.id)) {
      const next = choosePerson(start, to.id);
      expect(next.personId).toBe(to.id);
      // A personal quote can never carry over to someone else.
      expect(next.quoteId, to.id).not.toBe(start.quoteId);
      // Whatever is selected now (the only option, or nothing) belongs to the new person.
      if (next.quoteId) expect(getSelectableQuotes(to).map((q) => q.id)).toContain(next.quoteId);
      expect(resolveDesign(next)!.quote?.id).toBe(next.quoteId);
      expect(next.size).toBe('L');
    }
  });

  it('leaves no quote selected when the new person has several options or none', () => {
    const from = getPerson('edgar-amos-love')!;
    const start: DraftSelection = { personId: from.id, quoteId: 'edgar-amos-love-shining-light' };
    for (const to of [...several, ...none].filter((p) => p.id !== from.id)) {
      const next = choosePerson(start, to.id);
      expect(next.quoteId, to.id).toBeUndefined();
    }
    expect(none.length + several.length).toBeGreaterThan(0);
  });

  it('keeps a slogan when switching to a founder of the same organization who is offered it, and clears it otherwise', () => {
    const pairs = divineNine.flatMap((a) =>
      divineNine
        .filter((b) => b.id !== a.id && b.organizationId === a.organizationId)
        .filter(() => getOrderedQuoteOptions(a).slogans.length > 0)
        .map((b) => [a, b] as const),
    );
    let kept = 0;
    let cleared = 0;
    for (const [a, b] of pairs) {
      const slogan = getOrderedQuoteOptions(a).slogans[0]!;
      const next = choosePerson({ personId: a.id, quoteId: slogan.id }, b.id);
      if (getOrderedQuoteOptions(b).slogans.some((q) => q.id === slogan.id)) {
        expect(next.quoteId, `${a.id} -> ${b.id}`).toBe(slogan.id);
        kept += 1;
      } else {
        // The slogan is not one of b's options (b has documented quotes of their own).
        expect(next.quoteId === undefined || getSelectableQuotes(b).some((q) => q.id === next.quoteId), `${a.id} -> ${b.id}`).toBe(true);
        expect(next.quoteId).not.toBe(slogan.id);
        cleared += 1;
      }
    }
    expect(kept).toBeGreaterThan(0);
    expect(cleared).toBeGreaterThan(0);
  });

  it('selects the only option automatically', () => {
    expect(single.length).toBeGreaterThan(0);
    for (const person of single) {
      const next = choosePerson({}, person.id);
      expect(next.quoteId, person.id).toBe(getSelectableQuotes(person)[0]!.id);
      expect(withAutoQuote({ personId: person.id })).toEqual({ personId: person.id, quoteId: next.quoteId });
    }
    for (const person of [...none, ...several]) expect(choosePerson({}, person.id).quoteId).toBeUndefined();
  });

  it('keeps the size, which belongs to the shopper rather than the design', () => {
    const [a, b] = people;
    expect(choosePerson({ personId: a!.id, size: '2XL' }, b!.id).size).toBe('2XL');
  });

  it('ignores unknown people', () => {
    const start: DraftSelection = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light' };
    expect(choosePerson(start, 'nobody-by-this-name')).toEqual(start);
  });
});

describe('garment keep or fallback', () => {
  const d9 = getPerson('edgar-amos-love')!;
  const bh = blackHistory.find((p) => p.defaultGarmentId !== d9.defaultGarmentId)!;

  it('follows the new person’s approved color until the shopper picks one', () => {
    const next = choosePerson({ personId: d9.id }, bh.id);
    expect(next.garmentId).toBeUndefined();
    expect(resolveDesign(next)!.garment.id).toBe(bh.defaultGarmentId);
  });

  it('keeps a picked color when the new collection offers it', () => {
    const picked = chooseGarment({ personId: d9.id }, sharedGarment.id);
    expect(picked.garmentId).toBe(sharedGarment.id);
    const next = choosePerson(picked, bh.id);
    expect(next.garmentId).toBe(sharedGarment.id);
    expect(resolveDesign(next)!.garment.id).toBe(sharedGarment.id);
  });

  it('falls back to the new approved color when the picked one is not offered', () => {
    const picked = chooseGarment({ personId: d9.id }, divineNineOnly.id);
    expect(picked.garmentId).toBe(divineNineOnly.id);
    const next = choosePerson(picked, bh.id);
    expect(next.garmentId).toBeUndefined();
    expect(resolveDesign(next)!.garment.id).toBe(bh.defaultGarmentId);
  });

  it('refuses colors outside the collection', () => {
    expect(chooseGarment({ personId: bh.id }, divineNineOnly.id).garmentId).toBeUndefined();
  });
});

describe('quote and size choices', () => {
  it('accepts only the current person’s quotes', () => {
    const person = getPerson('edgar-amos-love')!;
    expect(chooseQuote({ personId: person.id }, 'edgar-amos-love-shining-light').quoteId).toBe('edgar-amos-love-shining-light');
    expect(chooseQuote({ personId: person.id }, 'mamie-till-mobley-let-the-people-see').quoteId).not.toBe(
      'mamie-till-mobley-let-the-people-see',
    );
    expect(chooseQuote({ personId: person.id }, 'sigma-gamma-rho-slogan').quoteId).not.toBe('sigma-gamma-rho-slogan');
  });

  it('has no default size and accepts only catalog sizes', () => {
    const base = normalizeSelection({ personId: 'edgar-amos-love' });
    expect(base.size).toBeUndefined();
    expect(resolveDesign(base)!.size).toBeUndefined();
    expect(chooseSize(base, 'XL').size).toBe('XL');
    expect(chooseSize(base, 'XXXL' as never).size).toBeUndefined();
  });
});

describe('steps', () => {
  const quote = getQuote('edgar-amos-love-shining-light')!;

  it('tracks completion, reachability and the starting step', () => {
    expect(getStepStatus({})).toEqual({ person: false, quote: false, customize: false });
    expect(initialStep({})).toBe('person');
    const withPerson = { personId: 'edgar-amos-love' };
    expect(getStepStatus(withPerson).person).toBe(true);
    expect(canOpenStep('quote', getStepStatus(withPerson))).toBe(true);
    expect(canOpenStep('customize', getStepStatus(withPerson))).toBe(false);
    const withQuote = { ...withPerson, quoteId: quote.id };
    expect(initialStep(withQuote)).toBe('customize');
    expect(getStepStatus(withQuote).customize).toBe(false);
    expect(getStepStatus({ ...withQuote, size: 'M' })).toEqual({ person: true, quote: true, customize: true });
  });

  it('explains what is missing before moving on', () => {
    expect(several.length).toBeGreaterThan(0);
    expect(getStepHint('person', {})).toBe('Choose a person to continue.');
    expect(getStepHint('person', { personId: 'edgar-amos-love' })).toBeNull();
    expect(getStepHint('quote', { personId: several[0]!.id })).toBe('Choose a quote to continue.');
    expect(getStepHint('customize', { personId: 'edgar-amos-love', quoteId: quote.id })).toBe('Choose a size to save your design.');
    expect(getStepHint('customize', { personId: 'edgar-amos-love', quoteId: quote.id, size: 'S' })).toBeNull();
    // The hint for a person with nothing to print is covered with a synthetic person in empty-quote.test.tsx.
  });
});

describe('deriveDesignState', () => {
  const saved: SavedDesign = {
    id: 'saved-1',
    schemaVersion: 1,
    personId: 'edgar-amos-love',
    quoteId: 'edgar-amos-love-shining-light',
    garmentId: 'wine',
    size: 'XL',
    createdAt: '2026-11-30T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
  };
  const deps = (draft: DraftSelection = {}, list: SavedDesign[] = [saved]) => ({
    getSavedDesign: (id: string) => list.find((d) => d.id === id),
    loadDraft: () => draft,
  });

  it('reads the selection, view and saved id from the URL and drops invalid values', () => {
    const state = deriveDesignState(
      new URLSearchParams('person=edgar-amos-love&quote=mamie-till-mobley-let-the-people-see&color=wine&size=M&view=sleeves'),
      deps(),
    );
    expect(state.selection.personId).toBe('edgar-amos-love');
    expect(state.selection.quoteId).not.toBe('mamie-till-mobley-let-the-people-see');
    expect(state.selection.garmentId).toBe('wine');
    expect(state.selection.size).toBe('M');
    expect(state.view).toBe('sleeves');
  });

  it('opens a saved design from saved=<id> alone', () => {
    const state = deriveDesignState(new URLSearchParams('saved=saved-1'), deps());
    expect(state.savedId).toBe('saved-1');
    expect(state.selection).toEqual({
      personId: 'edgar-amos-love',
      quoteId: 'edgar-amos-love-shining-light',
      garmentId: 'wine',
      size: 'XL',
    });
    expect(state.notice).toBeUndefined();
  });

  it('lets URL choices win over the saved copy, so unsaved edits survive a refresh', () => {
    const state = deriveDesignState(new URLSearchParams('saved=saved-1&person=edgar-amos-love&size=S'), deps());
    expect(state.savedId).toBe('saved-1');
    expect(state.selection.size).toBe('S');
  });

  it('restores the draft only when the URL has no design parameters', () => {
    const draft = { personId: 'bessie-coleman', size: 'M' as const };
    expect(deriveDesignState(new URLSearchParams(''), deps(draft)).selection.personId).toBe('bessie-coleman');
    expect(deriveDesignState(new URLSearchParams('view=collar'), deps(draft)).selection.personId).toBe('bessie-coleman');
    expect(deriveDesignState(new URLSearchParams('person=unknown-person'), deps(draft)).selection).toEqual({});
  });

  it('restores the saved design the draft was editing, while it still exists, so saving again updates it', () => {
    const draft = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'wine', size: 'L' as const };
    const withDraftId = (savedId: string | undefined, list: SavedDesign[] = [saved]) => ({ ...deps(draft, list), loadDraftSavedId: () => savedId });

    const resumed = deriveDesignState(new URLSearchParams(''), withDraftId('saved-1'));
    expect(resumed.savedId).toBe('saved-1');
    // The draft's own choices win over the saved copy (they are the unsaved edits).
    expect(resumed.selection.size).toBe('L');
    expect(resumed.notice).toBeUndefined();

    // Deleted since (or never on this device): the draft opens as a new design, without a warning.
    const gone = deriveDesignState(new URLSearchParams(''), withDraftId('saved-1', []));
    expect(gone.savedId).toBeUndefined();
    expect(gone.notice).toBeUndefined();
    expect(gone.selection.personId).toBe('edgar-amos-love');

    // Design parameters in the URL ignore the draft entirely.
    expect(deriveDesignState(new URLSearchParams('person=bessie-coleman'), withDraftId('saved-1')).savedId).toBeUndefined();
  });

  it('flags a saved id that is not on this device, and a saved design the catalog no longer supports', () => {
    const missing = deriveDesignState(new URLSearchParams('saved=gone'), deps());
    expect(missing.savedId).toBeUndefined();
    expect(missing.notice).toBe('saved-missing');
    const outdated = deriveDesignState(new URLSearchParams('saved=old'), deps({}, [{ ...saved, id: 'old', personId: 'removed-person' }]));
    expect(outdated.notice).toBe('saved-outdated');
    expect(outdated.selection).toEqual({});
  });
});
