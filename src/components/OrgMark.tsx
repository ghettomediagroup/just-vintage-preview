import type { CSSProperties } from 'react';
import { getGarment } from '../data/catalog';
import { pickInk } from '../lib/ink';
import type { Organization } from '../types/catalog';
import './OrgMark.css';

export interface OrgMarkProps {
  organization: Organization;
  size?: 'sm' | 'md' | 'lg';
  /** Also print the founding year under the letters, like the sleeve pair. */
  showYear?: boolean;
  className?: string;
}

/**
 * The organization's Greek letters printed in its signature garment color and
 * ink, like a sleeve swatch. Decorative: the letters are always also given as text nearby.
 */
export function OrgMark({ organization, size = 'md', showYear = false, className }: OrgMarkProps) {
  const garment = getGarment(organization.signatureGarmentId);
  const style: CSSProperties | undefined = garment
    ? { backgroundColor: garment.hex, color: pickInk(garment, organization).ink.hex }
    : undefined;
  return (
    <span className={['org-mark', `org-mark--${size}`, className].filter(Boolean).join(' ')} style={style} aria-hidden="true">
      <span className="org-mark__letters" lang="el">
        {organization.greekLetters}
      </span>
      {showYear ? <span className="org-mark__year">{organization.foundingYear}</span> : null}
    </span>
  );
}
