import { describe, expect, it } from 'vitest';
import { getQuote, getQuoteTypeLabel } from '../../src/data/catalog';
import { resolveDesign } from '../../src/lib/resolveDesign';
import {
  SLOGAN_CREDIT_PREFIX,
  attributionFor,
  buildDesignShareUrl,
  buildDesignSummary,
  buildShareText,
  completeSelection,
  selectionFromDesign,
} from '../../src/lib/summary';
import type { DraftSelection } from '../../src/types/catalog';

const ORIGIN = 'https://jvnf.example';

function design(selection: DraftSelection) {
  const resolved = resolveDesign(selection);
  if (!resolved) throw new Error(`No design for ${JSON.stringify(selection)}`);
  return resolved;
}

describe('design summary', () => {
  it('builds the Divine Nine format from the spec, sleeves from the wearer’s point of view', () => {
    const quote = getQuote('edgar-amos-love-shining-light')!;
    const summary = buildDesignSummary(
      design({ personId: 'edgar-amos-love', quoteId: quote.id, garmentId: 'royal-purple', size: 'XL' }),
      { origin: ORIGIN },
    );
    expect(summary).toBe(
      [
        'Just Vintage, Not Forgotten: custom T-shirt design',
        'Collection: Divine Nine Founders',
        'Organization: Omega Psi Phi (ΩΨΦ, founded 1911)',
        'Person: Edgar Amos Love',
        `Quote: "${quote.text}"`,
        'Quote type: Personal quote',
        `Source: ${quote.sourceUrl}`,
        'Garment color: Royal Purple',
        'Size: XL',
        'Ink: Old Gold',
        "Wearer's right sleeve: 1911",
        "Wearer's left sleeve: ΩΨΦ",
        'Inside collar: JUST VINTAGE / NOT FORGOTTEN / XL',
        `Design link: ${ORIGIN}/design?person=edgar-amos-love&quote=${quote.id}&color=royal-purple&size=XL`,
      ].join('\n'),
    );
  });

  it('builds the Black History format: plain sleeves and no organization line', () => {
    const quote = getQuote('bessie-coleman-air-free-from-prejudices')!;
    const resolved = design({ personId: 'bessie-coleman', quoteId: quote.id, size: 'M' });
    const summary = buildDesignSummary(resolved, { origin: ORIGIN });
    expect(summary).toBe(
      [
        'Just Vintage, Not Forgotten: custom T-shirt design',
        'Collection: Black History',
        'Person: Bessie Coleman',
        `Quote: "${quote.text}"`,
        `Quote type: ${getQuoteTypeLabel(quote)}`,
        `Source: ${quote.sourceUrl}`,
        `Garment color: ${resolved.garment.name}`,
        'Size: M',
        `Ink: ${resolved.ink.name}`,
        'Sleeves: Plain (no sleeve print)',
        'Inside collar: JUST VINTAGE / NOT FORGOTTEN / M',
        `Design link: ${ORIGIN}/design?person=bessie-coleman&quote=${quote.id}&color=${resolved.garment.id}&size=M`,
      ].join('\n'),
    );
    expect(summary).not.toMatch(/Organization:|Wearer's/);
  });

  it('labels an organization slogan and names the founder as featured, never as the author', () => {
    const quote = getQuote('sigma-gamma-rho-slogan')!;
    const summary = buildDesignSummary(
      design({ personId: 'mary-lou-allison-gardner-little', quoteId: quote.id, garmentId: 'royal-blue', size: 'L' }),
      { origin: ORIGIN },
    );
    const lines = summary.split('\n');
    expect(lines).toContain('Organization: Sigma Gamma Rho (ΣΓΡ, founded 1922)');
    expect(lines).toContain('Featured founder: Mary Lou Allison Gardner Little');
    expect(lines).toContain(`Quote: "${quote.text}"`);
    expect(lines).toContain('Quote type: Sigma Gamma Rho slogan (organization slogan, not a personal quote)');
    expect(lines).toContain("Wearer's right sleeve: 1922");
    expect(lines).toContain("Wearer's left sleeve: ΣΓΡ");
    expect(lines).toContain('Inside collar: JUST VINTAGE / NOT FORGOTTEN / L');
    expect(lines.some((line) => line.startsWith('Person:'))).toBe(false);
    // Featured founder comes right after the organization, where Person would be.
    expect(lines.indexOf('Featured founder: Mary Lou Allison Gardner Little')).toBe(3);
  });

  it('never prints a stale quote that belongs to someone else', () => {
    const summary = buildDesignSummary(
      design({ personId: 'nikki-giovanni', quoteId: 'edgar-amos-love-shining-light', size: 'S' }),
      { origin: ORIGIN },
    );
    expect(summary).toContain('Quote: Not chosen yet');
    expect(summary).not.toContain(getQuote('edgar-amos-love-shining-light')!.text);
    expect(summary).not.toContain('quote=edgar-amos-love');
  });

  it('says when the size is still missing', () => {
    const summary = buildDesignSummary(design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light' }), {
      origin: ORIGIN,
    });
    expect(summary).toContain('Size: Not chosen yet');
    expect(summary).toContain('Inside collar: JUST VINTAGE / NOT FORGOTTEN / size not chosen');
  });

  it('uses the page origin for the share link by default and never includes a saved id', () => {
    const resolved = design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', size: 'XL' });
    const url = buildDesignShareUrl(resolved);
    expect(url.startsWith(`${window.location.origin}/design?`)).toBe(true);
    expect(url).not.toContain('saved=');
    // The garment actually shown is part of the link, so the design reopens in the same color.
    expect(url).toContain('color=royal-purple');
  });
});

describe('selection helpers', () => {
  it('completes a selection only when a compatible quote and a size are chosen', () => {
    expect(completeSelection(null)).toBeNull();
    expect(completeSelection(design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light' }))).toBeNull();
    expect(
      completeSelection(design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', size: 'L' })),
    ).toEqual({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'L' });
    expect(selectionFromDesign(design({ personId: 'bessie-coleman' }))).toEqual({
      personId: 'bessie-coleman',
      garmentId: design({ personId: 'bessie-coleman' }).garment.id,
    });
  });

  it('writes share text and attribution that honor founders instead of attributing slogans', () => {
    const slogan = design({ personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan' });
    expect(SLOGAN_CREDIT_PREFIX).toBe('Honoring founder');
    expect(attributionFor(slogan)).toBe('Honoring founder Mary Lou Allison Gardner Little');
    expect(buildShareText(slogan)).toContain('Sigma Gamma Rho slogan, honoring founder Mary Lou Allison Gardner Little');
    const personal = design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light' });
    expect(attributionFor(personal)).toBe('Edgar Amos Love');
    for (const text of [buildShareText(slogan), buildShareText(personal)]) expect(text).not.toContain('\u2014');
  });
});
