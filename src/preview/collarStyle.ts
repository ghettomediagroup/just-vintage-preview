/**
 * The inside-collar print follows the approved collage a design belongs to.
 * Every collage stacks JUST VINTAGE over NOT FORGOTTEN above the size, but the
 * lettering differs:
 *
 * - heritage: all eight Black History collages. Two equal bold lines, a small size, no rules.
 * - omega: the Omega Psi Phi collage. A large first line, a smaller spaced second line, and the size between two rules.
 * - spaced: the Alpha, Kappa and Delta collage. Small, evenly spaced caps on all three lines.
 * - classic: the Sigma, Zeta and Iota collage. A large first line, a smaller second line, and a bold size.
 */
import type { ResolvedDesign } from '../types/catalog';
import { collages } from '../data/catalog';

export type CollarStyle = 'heritage' | 'omega' | 'spaced' | 'classic';

const BY_COLLAGE: Readonly<Record<string, CollarStyle>> = {
  'omega-psi-phi-four-founders': 'omega',
  'alpha-kappa-and-delta': 'spaced',
  'sigma-zeta-and-iota': 'classic',
};

/** Collar lettering for a design. A blank shirt (no person yet) uses the Black History style. */
export function collarStyle(design: ResolvedDesign | null): CollarStyle {
  const organizationId = design?.organization?.id;
  if (!organizationId) return 'heritage';
  const collage = collages.find((c) => c.organizationIds?.includes(organizationId));
  return (collage && BY_COLLAGE[collage.id]) ?? 'omega';
}
