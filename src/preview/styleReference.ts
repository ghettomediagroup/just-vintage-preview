/**
 * Chooses the "Style reference" image shown when a person has no standalone
 * portrait yet: their approved mockup crop first, then the collage they appear
 * on, then (for founders without a mockup) a collage of their organization.
 */
import type { Person } from '../types/catalog';
import { collages, getCollagesForPerson } from '../data/catalog';

export interface StyleReferenceImage {
  src: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  label: string;
  /** Optional caption, for example when the printed mockup line differs from the documented quote. */
  note?: string;
  kind: 'mockup' | 'collage';
}

export function getStyleReferences(person: Person): StyleReferenceImage[] {
  const refs: StyleReferenceImage[] = [];
  if (person.mockup?.image) {
    refs.push({
      kind: 'mockup',
      src: person.mockup.image,
      alt: `Approved concept mockup of the ${person.displayName} shirt.`,
      label: 'Style reference: approved concept mockup',
      note: person.mockupNote,
    });
  }
  const collage =
    getCollagesForPerson(person.id)[0] ??
    (person.organizationId ? collages.find((c) => c.organizationIds?.includes(person.organizationId!)) : undefined);
  if (collage) {
    refs.push({
      kind: 'collage',
      src: collage.image.src,
      srcSet: collage.image.srcSet,
      sizes: '(min-width: 1024px) 320px, 90vw',
      alt: collage.alt,
      label: `Style reference: ${collage.title} collage`,
      note: person.mockup ? person.mockupNote : undefined,
    });
  }
  return refs;
}
