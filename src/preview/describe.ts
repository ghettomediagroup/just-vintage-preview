/**
 * Plain-language descriptions of a design, used for the shirt's accessible name
 * and the visible caption under the preview. Every fact comes from the resolved
 * design (and so from the catalog); nothing is added here.
 */
import type { ResolvedDesign } from '../types/catalog';

export const NULL_PROMPT = 'Choose a person to start your design.';
export const DEFAULT_PLACEHOLDER = 'Choose a quote';
export const COLLAR_LINE_1 = 'JUST VINTAGE';
export const COLLAR_LINE_2 = 'NOT FORGOTTEN';

export function isSlogan(design: ResolvedDesign): boolean {
  return design.quote?.type === 'organization-slogan';
}

/** The attribution line printed under the quote. */
export function attributionText(design: ResolvedDesign): string {
  return isSlogan(design) ? `Honoring founder ${design.person.displayName}` : design.person.displayName;
}

function quoteSentence(design: ResolvedDesign): string {
  const { quote, person } = design;
  if (!quote) return `${person.displayName}, no quote chosen yet.`;
  if (quote.type === 'organization-slogan') {
    return `the ${quote.label ?? 'organization slogan'} “${quote.text}”, honoring founder ${person.displayName}.`;
  }
  return `“${quote.text}” by ${person.displayName}.`;
}

/** The portrait prints in its own ink when that differs from the quote ink (near black on Sand, for example). */
function portraitInkName(design: ResolvedDesign): string | undefined {
  return design.portraitInk.id !== design.ink.id ? design.portraitInk.name : undefined;
}

function nullDescription(prompt?: string): string {
  const text = prompt?.trim() ? prompt.trim() : NULL_PROMPT;
  return `Blank Sand T-shirt. ${/[.!?]$/.test(text) ? text : `${text}.`}`;
}

/** Accessible name for the front drawing. */
export function describeFront(design: ResolvedDesign | null, prompt?: string): string {
  if (!design) return nullDescription(prompt);
  const parts = [`${design.garment.name} T-shirt front printed in ${design.ink.name}: ${quoteSentence(design)}`];
  if (design.person.portrait) {
    const portraitInk = portraitInkName(design);
    parts.push(
      `Halftone portrait of ${design.person.displayName} below the quote${portraitInk ? `, printed in ${portraitInk}` : ''}.`,
    );
  }
  if (design.sleeves) {
    parts.push(`${design.sleeves.wearerRight} on the wearer's right sleeve and ${design.sleeves.wearerLeft} on the wearer's left sleeve.`);
  }
  return parts.join(' ');
}

export function describeSleeves(design: ResolvedDesign | null): string {
  if (!design) return 'Plain sleeves on a blank Sand T-shirt.';
  if (!design.sleeves) return `Plain ${design.garment.name} sleeves. Black History designs have plain sleeves.`;
  return `Wearer's right sleeve printed with ${design.sleeves.wearerRight}. Wearer's left sleeve printed with ${design.sleeves.wearerLeft}.`;
}

export function describeCollar(design: ResolvedDesign | null): string {
  const size = design?.size ? `size ${design.size}` : 'the size, once chosen';
  return `Inside back collar printed with ${COLLAR_LINE_1}, ${COLLAR_LINE_2} and ${size}.`;
}

/** Short visible summary of the whole design, shown under the preview. */
export function describeDesign(design: ResolvedDesign | null, prompt?: string): string {
  if (!design) return nullDescription(prompt);
  const intro = `${design.garment.name} T-shirt${design.size ? `, size ${design.size}` : ''}, printed in ${design.ink.name}.`;
  const portraitInk = portraitInkName(design);
  const portrait = design.person.portrait ? ` Halftone portrait below${portraitInk ? `, in ${portraitInk}` : ''}.` : '';
  const front = `Front: ${quoteSentence(design)}${portrait}`;
  const sleeves = design.sleeves
    ? `Sleeves: ${design.sleeves.wearerRight} on the wearer's right, ${design.sleeves.wearerLeft} on the wearer's left.`
    : 'Sleeves: plain.';
  const collar = `Inside collar: ${COLLAR_LINE_1} / ${COLLAR_LINE_2}${design.size ? ` / ${design.size}` : ''}.`;
  return [intro, front, sleeves, collar].join(' ');
}
