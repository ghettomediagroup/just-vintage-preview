/**
 * The preview panel used by the customizer and product pages: a "Preview"
 * heading, the ink readout, accessible view tabs (Front, Sleeves, Inside Collar),
 * the active view, a short text description, and a style reference when the
 * person has no standalone portrait yet. The props contract is fixed.
 *
 * On phones (below 640px) the panel is compact so the controls below it start
 * sooner: the text description sits in a disclosure (the shirt drawing keeps
 * its full accessible description) and the style reference shrinks to a small
 * thumbnail and one line, with its explanation on demand.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { Person, PreviewView, ResolvedDesign } from '../types/catalog';
import { formatRatio } from '../lib/contrast';
import { ShirtPreview } from './ShirtPreview';
import { describeDesign } from './describe';
import { getStyleReferences } from './styleReference';
import './preview.css';

export interface PreviewPanelProps {
  design: ResolvedDesign | null;
  view: PreviewView;
  onViewChange: (view: PreviewView) => void;
  /** Heading level for the panel title, so it fits the page outline. Defaults to 2. */
  headingLevel?: 2 | 3;
  placeholderText?: string;
}

export const PREVIEW_VIEWS: ReadonlyArray<{ id: PreviewView; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'sleeves', label: 'Sleeves' },
  { id: 'collar', label: 'Inside Collar' },
];

/** Width below which the panel uses its compact phone layout (matches the stylesheet). */
export const COMPACT_QUERY = '(max-width: 639.98px)';

function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/** True on phone widths. Follows the window as it resizes or rotates. */
export function useCompactPanel(): boolean {
  const [compact, setCompact] = useState(() => matches(COMPACT_QUERY));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(COMPACT_QUERY);
    const update = () => setCompact(list.matches);
    update();
    list.addEventListener?.('change', update);
    return () => list.removeEventListener?.('change', update);
  }, []);
  return compact;
}

/**
 * True while an element is laid out at a readable size. A page may visually
 * hide part of the panel (the customizer's compact preview keeps the
 * description only for screen readers); a disclosure must not leave an
 * invisible focus stop there.
 */
function useShown(ref: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const check = () => setShown(el.getBoundingClientRect().width > 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return shown;
}

function Disclosure({ summary, className, children }: { summary: string; className?: string; children: ReactNode }) {
  return (
    <details className={`jvp-disclosure${className ? ` ${className}` : ''}`}>
      <summary className="jvp-disclosure__summary">
        <span>{summary}</span>
        <svg className="jvp-disclosure__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="jvp-disclosure__body">{children}</div>
    </details>
  );
}

/** The visible text description: a paragraph, or a disclosure on phones. */
function DesignDetails({ text, compact }: { text: string; compact: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useShown(ref);
  return (
    <div ref={ref} className="jvp-panel__desc" data-compact={compact ? 'true' : undefined}>
      {compact && shown ? (
        <Disclosure summary="Design details">
          <p>{text}</p>
        </Disclosure>
      ) : (
        <p>{text}</p>
      )}
    </div>
  );
}

function StyleReference({ person, compact }: { person: Person; compact: boolean }) {
  const refs = getStyleReferences(person);
  const [index, setIndex] = useState(0);
  if (refs.length === 0) return null;
  const current = refs[Math.min(index, refs.length - 1)]!;
  const imageFailed = index >= refs.length;
  const explanation = (
    <>
      <p>
        A standalone portrait of {person.displayName} is not ready yet, so this preview shows the clean type-only
        layout.
      </p>
      {current.note && <p className="jvp-ref__note">{current.note}</p>}
    </>
  );
  return (
    <figure
      className={`jvp-ref${compact ? ' jvp-ref--compact' : ''}`}
      data-testid="style-reference"
      data-kind={current.kind}
    >
      {!imageFailed && (
        <span className={`jvp-ref__frame jvp-ref__frame--${current.kind}`}>
          <img
            key={current.src}
            className="jvp-ref__img"
            src={current.src}
            srcSet={current.srcSet}
            sizes={current.srcSet ? current.sizes : undefined}
            alt={current.alt}
            loading="lazy"
            decoding="async"
            onError={() => setIndex((i) => i + 1)}
          />
        </span>
      )}
      <figcaption className="jvp-ref__text">
        <span className="jvp-ref__label">{current.label}</span>
        {compact ? (
          <Disclosure summary="About this reference" className="jvp-ref__more">
            {explanation}
          </Disclosure>
        ) : (
          explanation
        )}
      </figcaption>
    </figure>
  );
}

function InkReadout({ design }: { design: ResolvedDesign }) {
  // The portrait prints in its own neutral ink on most garments (near black on Sand, cream on dark colors).
  const portraitInk = design.person.portrait && design.portraitInk.id !== design.ink.id ? design.portraitInk : undefined;
  return (
    <p className="jvp-panel__ink" data-testid="ink-readout">
      <span className="jvp-panel__ink-item">
        <span className="jvp-panel__swatch" style={{ backgroundColor: design.ink.hex }} aria-hidden="true" />
        <span>
          Ink: {design.ink.name} · {formatRatio(design.ink.contrast)} contrast
        </span>
      </span>
      {portraitInk && (
        <span className="jvp-panel__ink-item" data-testid="portrait-ink-readout">
          <span className="visually-hidden">. </span>
          <span className="jvp-panel__swatch" style={{ backgroundColor: portraitInk.hex }} aria-hidden="true" />
          <span>Portrait: {portraitInk.name}</span>
        </span>
      )}
    </p>
  );
}

export function PreviewPanel({ design, view, onViewChange, headingLevel = 2, placeholderText }: PreviewPanelProps) {
  const base = `jvp${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tabRefs = useRef(new Map<PreviewView, HTMLButtonElement>());
  const compact = useCompactPanel();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const headingId = `${base}-title`;
  const tabId = (v: PreviewView) => `${base}-tab-${v}`;
  const panelId = (v: PreviewView) => `${base}-panel-${v}`;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const focused = (event.target as HTMLElement).dataset.view as PreviewView | undefined;
    const index = PREVIEW_VIEWS.findIndex((v) => v.id === (focused ?? view));
    const last = PREVIEW_VIEWS.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = index >= last ? 0 : index + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = index <= 0 ? last : index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = PREVIEW_VIEWS[next]!.id;
    if (target !== view) onViewChange(target);
    tabRefs.current.get(target)?.focus();
  }

  return (
    <section className={`jvp-panel${compact ? ' jvp-panel--compact' : ''}`} data-testid="preview" aria-labelledby={headingId}>
      <div className="jvp-panel__head">
        <Heading id={headingId} className="jvp-panel__title">
          Preview
        </Heading>
        {design && <InkReadout design={design} />}
      </div>

      <div className="jvp-tabs" role="tablist" aria-label="Preview views" onKeyDown={handleKeyDown}>
        {PREVIEW_VIEWS.map(({ id, label }) => {
          const selected = id === view;
          return (
            <button
              key={id}
              ref={(el) => {
                if (el) tabRefs.current.set(id, el);
                else tabRefs.current.delete(id);
              }}
              type="button"
              role="tab"
              id={tabId(id)}
              className="jvp-tab"
              aria-selected={selected}
              aria-controls={panelId(id)}
              tabIndex={selected ? 0 : -1}
              data-view={id}
              data-testid={`preview-view-${id}`}
              onClick={() => {
                if (!selected) onViewChange(id);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div
        className="jvp-stage"
        role="tabpanel"
        id={panelId(view)}
        aria-labelledby={tabId(view)}
        tabIndex={0}
        data-testid={`preview-panel-${view}`}
      >
        <ShirtPreview design={design} view={view} variant="full" placeholderText={placeholderText} />
      </div>

      <DesignDetails text={describeDesign(design, placeholderText)} compact={compact} />

      {design && !design.person.portrait && (
        <StyleReference key={design.person.id} person={design.person} compact={compact} />
      )}
    </section>
  );
}
