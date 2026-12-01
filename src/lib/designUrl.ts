/**
 * Design state in the URL, so refreshing and sharing restore the design.
 * Format: /design?person=<id>&quote=<id>&color=<garmentId>&size=<size>&view=<view>&saved=<savedId>
 */
import type { DraftSelection, PreviewView } from '../types/catalog';
import { ROUTER_BASENAME } from './basePath';
import { sanitizeSelection } from './resolveDesign';

export const DESIGN_PATH = '/design';

const VIEWS: PreviewView[] = ['front', 'sleeves', 'collar'];

export interface DesignUrlState {
  selection: DraftSelection;
  view: PreviewView;
  savedId?: string;
}

export function isPreviewView(value: unknown): value is PreviewView {
  return typeof value === 'string' && (VIEWS as string[]).includes(value);
}

/** Reads design state from URL search params. Invalid or incompatible values are dropped. */
export function parseDesignParams(params: URLSearchParams): DesignUrlState {
  const raw: DraftSelection = {
    personId: params.get('person') ?? undefined,
    quoteId: params.get('quote') ?? undefined,
    garmentId: params.get('color') ?? undefined,
    size: (params.get('size') ?? undefined) as DraftSelection['size'],
  };
  const view = params.get('view');
  const saved = params.get('saved');
  return {
    selection: sanitizeSelection(raw),
    view: isPreviewView(view) ? view : 'front',
    savedId: saved && /^[A-Za-z0-9-]{1,64}$/.test(saved) ? saved : undefined,
  };
}

/** True when the URL carries any design parameter at all. */
export function hasDesignParams(params: URLSearchParams): boolean {
  return ['person', 'quote', 'color', 'size', 'saved'].some((k) => params.has(k));
}

export function serializeDesignParams(state: {
  selection: DraftSelection;
  view?: PreviewView;
  savedId?: string | null;
}): URLSearchParams {
  const clean = sanitizeSelection(state.selection);
  const params = new URLSearchParams();
  if (state.savedId) params.set('saved', state.savedId);
  if (clean.personId) params.set('person', clean.personId);
  if (clean.quoteId) params.set('quote', clean.quoteId);
  if (clean.garmentId) params.set('color', clean.garmentId);
  if (clean.size) params.set('size', clean.size);
  if (state.view && state.view !== 'front') params.set('view', state.view);
  return params;
}

/** Relative link into the customizer, e.g. for "Customize this shirt" buttons. */
export function buildDesignPath(selection: DraftSelection, options: { view?: PreviewView; savedId?: string | null } = {}): string {
  const qs = serializeDesignParams({ selection, view: options.view, savedId: options.savedId }).toString();
  return qs ? `${DESIGN_PATH}?${qs}` : DESIGN_PATH;
}

/** Absolute share link (no saved id, since saved designs live only on this device). */
export function buildShareUrl(selection: DraftSelection, origin: string = window.location.origin): string {
  return `${origin}${ROUTER_BASENAME === '/' ? '' : ROUTER_BASENAME}${buildDesignPath(selection)}`;
}
