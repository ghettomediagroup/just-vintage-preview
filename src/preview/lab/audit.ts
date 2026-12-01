/**
 * Geometry checks for the preview lab: the printed type must stay inside the
 * print area, never overflow sideways, and never touch the portrait.
 */
export interface AuditResult {
  ok: boolean;
  problems: string[];
  fit: number;
  quoteLines: number;
  quotePx: number;
}

const TOLERANCE = 0.75;

function lineCount(el: Element | null): number {
  if (!el) return 0;
  const range = document.createRange();
  range.selectNodeContents(el);
  const tops = new Set<number>();
  for (const rect of Array.from(range.getClientRects())) {
    if (rect.width > 0.5) tops.add(Math.round(rect.top));
  }
  return tops.size;
}

export function auditShirt(root: Element): AuditResult {
  const problems: string[] = [];
  const area = root.querySelector<HTMLElement>('[data-testid="print-area"]');
  const block = root.querySelector<HTMLElement>('.jvp-print__block');
  if (!area || !block) return { ok: true, problems, fit: 1, quoteLines: 0, quotePx: 0 };

  const a = area.getBoundingClientRect();
  const b = block.getBoundingClientRect();
  if (b.top < a.top - TOLERANCE || b.bottom > a.bottom + TOLERANCE) problems.push('type block leaves the print area');

  for (const child of Array.from(block.children) as HTMLElement[]) {
    if (child.scrollWidth > child.clientWidth + TOLERANCE) problems.push(`${child.className} overflows sideways`);
  }

  const range = document.createRange();
  range.selectNodeContents(block);
  for (const rect of Array.from(range.getClientRects())) {
    if (rect.width < 0.5) continue;
    if (rect.left < a.left - TOLERANCE || rect.right > a.right + TOLERANCE) {
      problems.push('glyphs outside the print area');
      break;
    }
    if (rect.bottom > a.bottom + TOLERANCE) {
      problems.push('glyphs below the print area');
      break;
    }
  }

  const portrait = root.querySelector<HTMLElement>('[data-testid="print-portrait"]');
  if (portrait) {
    const p = portrait.getBoundingClientRect();
    if (p.top < b.bottom - TOLERANCE) problems.push('portrait overlaps the type');
    if (p.bottom > a.bottom + TOLERANCE) problems.push('portrait leaves the print area');
    if (p.height < a.height * 0.35) problems.push('portrait squeezed below 35% of the print area');
  }

  const quote = block.querySelector('.jvp-print__quote');
  const fit = parseFloat(getComputedStyle(block).getPropertyValue('--fit')) || 1;
  const quotePx = quote ? parseFloat(getComputedStyle(quote).fontSize) : 0;
  return { ok: problems.length === 0, problems, fit, quoteLines: lineCount(quote), quotePx };
}
