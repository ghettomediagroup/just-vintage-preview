/**
 * Structural integrity of the catalog. These rules must hold at all times.
 * (Content completeness, such as every bio being filled in, is checked in catalog-content.test.ts.)
 */
import { describe, expect, it } from 'vitest';
import {
  collages,
  garments,
  getGarment,
  getInk,
  getOrganization,
  getPerson,
  getQuote,
  inks,
  isQuoteCompatible,
  organizations,
  people,
  quotes,
  sizes,
} from '../../src/data/catalog';

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;

// Values from the brief's "Divine Nine sleeve values" table.
const BRIEF_D9: Record<string, [number, string]> = {
  'alpha-phi-alpha': [1906, 'ΑΦΑ'],
  'alpha-kappa-alpha': [1908, 'ΑΚΑ'],
  'kappa-alpha-psi': [1911, 'ΚΑΨ'],
  'omega-psi-phi': [1911, 'ΩΨΦ'],
  'delta-sigma-theta': [1913, 'ΔΣΘ'],
  'phi-beta-sigma': [1914, 'ΦΒΣ'],
  'zeta-phi-beta': [1920, 'ΖΦΒ'],
  'sigma-gamma-rho': [1922, 'ΣΓΡ'],
  'iota-phi-theta': [1963, 'ΙΦΘ'],
};

function expectUnique(ids: string[]) {
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  expect(dupes).toEqual([]);
}

describe('catalog structure', () => {
  it('uses unique, stable kebab-case IDs everywhere', () => {
    for (const list of [organizations, people, quotes, garments, inks, collages]) {
      const ids = list.map((x) => x.id);
      expectUnique(ids);
      for (const id of ids) expect(id).toMatch(ID);
    }
    expectUnique(sizes.map((s) => s.id));
  });

  it('has all nine Divine Nine organizations with the exact founding years and Greek letters from the brief', () => {
    expect(organizations).toHaveLength(9);
    for (const org of organizations) {
      const expected = BRIEF_D9[org.id];
      expect(expected, `unexpected organization ${org.id}`).toBeDefined();
      expect(org.foundingYear).toBe(expected![0]);
      expect(org.greekLetters).toBe(expected![1]);
      for (const ch of org.greekLetters) {
        const cp = ch.codePointAt(0)!;
        expect(cp >= 0x0370 && cp <= 0x03ff, `${org.id} letter ${ch} is not Greek`).toBe(true);
      }
      expect(getGarment(org.signatureGarmentId), `${org.id} signature garment`).toBeDefined();
      for (const inkId of org.inkPreference) expect(getInk(inkId), `${org.id} ink ${inkId}`).toBeDefined();
      expect(org.historySourceUrl).toMatch(/^https:\/\//);
    }
  });

  it('keeps garments and inks valid', () => {
    for (const g of garments) {
      expect(g.hex).toMatch(HEX);
      expect(g.collections.length).toBeGreaterThan(0);
      for (const inkId of g.inkPreference) expect(getInk(inkId), `${g.id} ink ${inkId}`).toBeDefined();
    }
    for (const ink of inks) expect(ink.hex).toMatch(HEX);
    expect(getInk('cream')).toBeDefined();
    expect(getInk('ink-black')).toBeDefined();
  });

  it('links every person to valid collection, organization, garment and collage data', () => {
    for (const p of people) {
      expect(p.displayName.trim().length).toBeGreaterThan(0);
      expect(['black-history', 'divine-nine']).toContain(p.collection);
      if (p.collection === 'divine-nine') {
        expect(getOrganization(p.organizationId), `${p.id} organization`).toBeDefined();
      } else {
        expect(p.organizationId, `${p.id} is Black History and must not have an organization`).toBeUndefined();
      }
      const garment = getGarment(p.defaultGarmentId);
      expect(garment, `${p.id} default garment`).toBeDefined();
      expect(garment!.collections).toContain(p.collection);
      if (p.mockup) {
        const collage = collages.find((c) => c.id === p.mockup!.collageId);
        expect(collage, `${p.id} collage`).toBeDefined();
        expect(collage!.personIds[p.mockup.slot]).toBe(p.id);
      }
      if (p.featuredQuoteId) {
        const q = getQuote(p.featuredQuoteId);
        expect(q, `${p.id} featured quote`).toBeDefined();
        expect(isQuoteCompatible(p, q!)).toBe(true);
      }
    }
  });

  it('keeps every quote attributable, sourced and correctly typed', () => {
    for (const q of quotes) {
      expect(q.text.trim().length).toBeGreaterThan(0);
      expect(q.sourceUrl, q.id).toMatch(/^https?:\/\//);
      expect(q.sourceTitle.trim().length).toBeGreaterThan(0);
      if (q.type === 'organization-slogan') {
        expect(q.personId, `${q.id}: slogans must never be attributed to a person`).toBeUndefined();
        expect(getOrganization(q.organizationId), `${q.id} organization`).toBeDefined();
        expect(q.label, `${q.id} needs a visible label`).toBeTruthy();
      } else {
        expect(getPerson(q.personId), `${q.id} person`).toBeDefined();
      }
    }
  });

  it('lists every collage person exactly once across all collages', () => {
    const all = collages.flatMap((c) => c.personIds);
    expectUnique(all);
    for (const id of all) expect(getPerson(id), id).toBeDefined();
  });
});
