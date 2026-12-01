/**
 * Content rules for the finished catalog (after `npm run catalog` merges the research).
 * Structural rules live in catalog-structure.test.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collages,
  getFounders,
  getOrganization,
  getOrganizationSlogans,
  getPersonalQuotes,
  getPerson,
  getQuote,
  getQuoteOptions,
  organizations,
  people,
  quotes,
} from '../../src/data/catalog';

const publicDir = path.resolve(__dirname, '../../public');
const exists = (webPath: string) => fs.existsSync(path.join(publicDir, webPath));
const EM_DASH = /—/;

describe('catalog content', () => {
  it('has the full approved line-up: 48 Black History people and every Divine Nine founder roster', () => {
    expect(people.filter((p) => p.collection === 'black-history')).toHaveLength(48);
    const expectedFounders: Record<string, number> = {
      'alpha-phi-alpha': 7,
      'alpha-kappa-alpha': 16,
      'kappa-alpha-psi': 10,
      'omega-psi-phi': 4,
      'delta-sigma-theta': 22,
      'phi-beta-sigma': 3,
      'zeta-phi-beta': 5,
      'sigma-gamma-rho': 7,
      'iota-phi-theta': 12,
    };
    for (const org of organizations) {
      expect(getFounders(org.id), org.id).toHaveLength(expectedFounders[org.id]!);
    }
  });

  it('gives every person a sourced bio and a role, with no em dashes in text we wrote', () => {
    for (const p of people) {
      expect(p.bio.trim().length, `${p.id} bio`).toBeGreaterThan(20);
      expect(p.role?.trim().length ?? 0, `${p.id} role`).toBeGreaterThan(0);
      for (const field of [p.bio, p.role, p.noQuoteNote, p.mockupNote]) {
        expect(EM_DASH.test(field ?? ''), `${p.id} has an em dash`).toBe(false);
      }
      if (p.collection === 'divine-nine') expect(p.founderSourceUrl, `${p.id} founder source`).toMatch(/^https:\/\//);
    }
  });

  it('gives every person something printable, or an explanation', () => {
    for (const p of people) {
      const { personal, slogans } = getQuoteOptions(p);
      if (personal.length + slogans.length === 0) {
        expect(p.noQuoteNote, `${p.id} needs a noQuoteNote`).toBeTruthy();
      }
      if (personal.length === 0) expect(p.noQuoteNote, `${p.id} has no personal quote and needs a note`).toBeTruthy();
    }
  });

  it('features a printable line for everyone on an approved collage', () => {
    for (const c of collages) {
      for (const id of c.personIds) {
        const p = getPerson(id)!;
        expect(p.featuredQuoteId, `${id} featured quote`).toBeTruthy();
        expect(getQuote(p.featuredQuoteId), `${id} featured quote exists`).toBeDefined();
      }
    }
  });

  it('offers exactly one clearly labeled organization line per Divine Nine organization', () => {
    for (const org of organizations) {
      const slogans = getOrganizationSlogans(org.id);
      expect(slogans, org.id).toHaveLength(1);
      expect(slogans[0]!.label!.startsWith(org.name), `${org.id} label names the organization`).toBe(true);
      expect(slogans[0]!.personId).toBeUndefined();
    }
  });

  it('follows the owner instructions for the Sigma Gamma Rho and Phi Beta Sigma designs', () => {
    const sgrho = getOrganizationSlogans('sigma-gamma-rho')[0]!;
    expect(sgrho.text).toBe('Greater Service, Greater Progress');
    expect(sgrho.label).toBe('Sigma Gamma Rho slogan');
    expect(getPerson('mary-lou-allison-gardner-little')!.featuredQuoteId).toBe(sgrho.id);

    const pbs = getOrganizationSlogans('phi-beta-sigma')[0]!;
    expect(pbs.label).toBe('Phi Beta Sigma motto');
    const taylorPersonal = getPersonalQuotes('a-langston-taylor');
    for (const q of taylorPersonal) expect(q.text.toLowerCase()).not.toContain('culture for service');
  });

  it('never attributes a quote to a Divine Nine organization or a person in the wrong collection', () => {
    for (const q of quotes) {
      if (q.type === 'organization-slogan') {
        expect(getOrganization(q.organizationId)).toBeDefined();
      } else {
        expect(getPerson(q.personId)).toBeDefined();
        expect(q.organizationId).toBeUndefined();
      }
    }
  });

  it('ships every image the catalog points to', () => {
    for (const c of collages) {
      expect(exists(c.image.src), c.image.src).toBe(true);
      for (const part of c.image.srcSet.split(',')) expect(exists(part.trim().split(' ')[0]!), part).toBe(true);
      if (c.collarImage) expect(exists(c.collarImage), c.collarImage).toBe(true);
    }
    for (const p of people) {
      if (p.mockup) expect(exists(p.mockup.image), p.mockup.image).toBe(true);
      if (p.portrait) {
        expect(exists(p.portrait.light), p.portrait.light).toBe(true);
        expect(exists(p.portrait.dark), p.portrait.dark).toBe(true);
        expect(p.portrait.license.length).toBeGreaterThan(0);
        expect(p.portrait.sourceUrl).toMatch(/^https:\/\//);
      }
    }
  });
});
