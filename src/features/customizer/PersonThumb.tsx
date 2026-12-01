import { useState, type CSSProperties } from 'react';
import { getGarment, getOrganization } from '../../data/catalog';
import { pickInk } from '../../lib/ink';
import type { Person } from '../../types/catalog';

/** Initials for the type-only badge, e.g. "W. E. B. Du Bois" -> "WB". */
export function initialsOf(name: string): string {
  const parts = name.replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * Small decorative thumbnail for a person option: the approved mockup crop
 * when there is one, otherwise a badge in the person's approved garment color
 * with their initials (or their organization's Greek letters).
 */
export function PersonThumb({ person, className = 'cz-thumb' }: { person: Person; className?: string }) {
  const [failed, setFailed] = useState(false);
  const image = person.mockup?.image;

  if (image && !failed) {
    return (
      <span className={className} aria-hidden="true">
        <img src={image} alt="" width={600} height={560} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      </span>
    );
  }

  const garment = getGarment(person.defaultGarmentId);
  const organization = getOrganization(person.organizationId);
  const style = garment
    ? ({ '--thumb-bg': garment.hex, '--thumb-ink': pickInk(garment, organization).ink.hex } as CSSProperties)
    : undefined;
  return (
    <span className={`${className} ${className}--badge`} style={style} aria-hidden="true">
      <span>{organization ? organization.greekLetters : initialsOf(person.displayName)}</span>
    </span>
  );
}
