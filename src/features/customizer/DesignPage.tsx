/**
 * The customizer (route /design): choose a person, one of their documented
 * quotes, then a color and size, with a live shirt preview. Selections live in
 * the URL and in a local draft; saved designs live in this browser.
 *
 * Phones and tablets (below 1024px) stack the preview above the steps. There the
 * preview is compact (the shirt and its view tabs) and stays pinned to the top
 * while a design is in progress, so every choice shows on the shirt right away.
 * "Full preview" opens the whole panel (description and style reference included).
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation } from 'react-router';
import { addToCart, removeFromCart, restoreCartLine, useCart } from '../../lib/cart';
import { PreviewPanel } from '../../preview';
import { DEFAULT_FILTERS, type PersonFilters } from '../../lib/search';
import {
  canOpenStep,
  getSelectableQuotes,
  getStepHint,
  initialStep,
  STEP_ORDER,
  useDesignState,
  type StepId,
} from '../../lib/useDesignState';
import type { ResolvedDesign, SizeId } from '../../types/catalog';
import { CustomizeStep } from './CustomizeStep';
import { DesignReview } from './DesignReview';
import { PersonStep } from './PersonStep';
import { QuoteStep } from './QuoteStep';
import { StepProgress } from './StepProgress';
import './customizer.css';

const NEXT_LABELS: Partial<Record<StepId, string>> = {
  person: 'Quote',
  quote: 'Customize',
};

const STACKED_QUERY = '(max-width: 1023.98px)';

/** Space kept between a pinned preview or the action bar and the content scrolled next to it. */
const SCROLL_GAP = 12;

/** Where an element was on screen just before a change, so the next render can keep it there. */
interface Anchor {
  el: Element;
  top: number;
  /** Also scroll it out from under the pinned preview or the action bar. */
  reveal: boolean;
  at: number;
}

/** An anchor older than this was left by a choice that did not change anything, so it is ignored. */
const ANCHOR_TTL_MS = 1000;

interface StatusMessage {
  id: number;
  text: string;
  /** Show a link to the saved designs page next to the message. */
  savedLink?: boolean;
}

interface CartMessage {
  id: number;
  text: string;
}

/** How long the Add to cart button shows its check mark after adding. */
const ADDED_MS = 2400;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isStacked(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(STACKED_QUERY).matches;
}

/** True when the preview is pinned to the top of the screen (phones and tablets with room for it). */
function isPinned(preview: HTMLElement | null): boolean {
  return preview !== null && isStacked() && window.getComputedStyle(preview).position === 'sticky';
}

/**
 * The part of the screen that is not covered by the pinned preview (top) or the
 * sticky action bar (bottom), in viewport coordinates.
 */
function visibleBand(preview: HTMLElement | null, bar: HTMLElement | null): { top: number; bottom: number } {
  const top = preview && isPinned(preview) ? Math.max(0, preview.getBoundingClientRect().bottom) : 0;
  const barTop = bar ? bar.getBoundingClientRect().top : window.innerHeight;
  return { top: top + SCROLL_GAP, bottom: Math.min(window.innerHeight, barTop) - SCROLL_GAP };
}

/**
 * Moves focus to a step heading and scrolls so it is in view below a pinned
 * preview. Without a pinned preview (desktop, short screens), the preview and
 * the new step are shown together when they fit.
 */
function focusStepHeading(heading: HTMLElement | null, preview: HTMLElement | null, bar: HTMLElement | null) {
  if (!heading) return;
  heading.focus({ preventScroll: true });
  if (typeof window.scrollTo !== 'function') return;
  const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
  const box = heading.getBoundingClientRect();
  if (box.height === 0) return; // not laid out (tests)
  const visibleBottom = window.innerHeight - (bar?.offsetHeight ?? 0) - 16;

  if (preview && isPinned(preview)) {
    const visibleTop = preview.offsetHeight + SCROLL_GAP;
    if (box.top >= visibleTop && box.bottom <= visibleBottom) return;
    window.scrollTo({ top: Math.max(0, window.scrollY + box.top - visibleTop), behavior });
    return;
  }
  if (isStacked() && preview) {
    // Show the preview and the start of the new step together when they fit.
    const previewTop = preview.getBoundingClientRect().top;
    if (box.bottom - previewTop <= visibleBottom - 12) {
      window.scrollTo({ top: Math.max(0, window.scrollY + previewTop - 12), behavior });
      return;
    }
  }
  // Already in view: leave the page where it is. Otherwise bring the heading to the top.
  if (box.top >= 0 && box.bottom <= visibleBottom) return;
  window.scrollTo({ top: Math.max(0, window.scrollY + box.top - 16), behavior });
}

function placeholderFor(design: ResolvedDesign | null): string {
  if (!design) return 'Choose a person to begin';
  if (design.quote) return '';
  return getSelectableQuotes(design.person).length > 0 ? 'Choose a quote' : 'No documented quote yet';
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

/**
 * Marks the page with how the shopper last interacted: data-modality="keyboard"
 * after a key press, "pointer" after a click or tap. Safari does not match
 * :focus-visible when arrow keys move focus within a radio group, so the custom
 * radios also draw their focus ring for :focus while the keyboard is in use.
 */
function useInputModality(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const set = (mode: 'keyboard' | 'pointer') => {
      if (root.dataset.modality !== mode) root.dataset.modality = mode;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey) return;
      set('keyboard');
    };
    const onPointerDown = () => set('pointer');
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [ref]);
}

export function DesignPage() {
  const uid = useId();
  const state = useDesignState();
  const { design, selection, status, complete } = state;

  const [step, setStep] = useState<StepId>(() => initialStep(selection));
  const [filters, setFilters] = useState<PersonFilters>(DEFAULT_FILTERS);
  const [message, setMessage] = useState<StatusMessage | null>(null);
  const [cartMessage, setCartMessage] = useState<CartMessage | null>(null);
  const [justAdded, setJustAdded] = useState(false);
  const cart = useCart();
  const cartCount = cart.reduce((n, l) => n + l.qty, 0);
  const location = useLocation();
  /** Opened from "Edit design" in the cart: Add to cart then updates that cart line instead of adding another. */
  const [editLineId, setEditLineId] = useState<string | null>(() => {
    const id = (location.state as { cartLineId?: unknown } | null)?.cartLineId;
    return typeof id === 'string' ? id : null;
  });
  const editingLine = editLineId ? cart.find((l) => l.id === editLineId) : undefined;
  /** Phones and tablets: the whole preview panel instead of the compact pinned one. */
  const [expanded, setExpanded] = useState(false);
  const messageCounter = useRef(0);
  const focusPending = useRef(false);
  /** Bumped whenever focus should move to the current step heading, even if the step did not change. */
  const [focusRequest, setFocusRequest] = useState(0);
  const pageRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  /** An element that should stay where it is on screen through the next render (the option just chosen). */
  const anchorRef = useRef<Anchor | null>(null);
  const expandScrollPending = useRef(false);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  useInputModality(pageRef);

  // A step can become unavailable (for example after following a link with a
  // different person); fall back to the first step that still needs a choice.
  const currentStep: StepId = canOpenStep(step, status) ? step : initialStep(selection);
  const stepIndex = STEP_ORDER.indexOf(currentStep);
  const headingId = (id: StepId) => `${uid}-${id}-heading`;

  const announce = useCallback((text: string, savedLink = false) => {
    messageCounter.current += 1;
    setCartMessage(null);
    setMessage({ id: messageCounter.current, text, savedLink });
  }, []);

  const announceCart = useCallback((text: string) => {
    messageCounter.current += 1;
    setMessage(null);
    setCartMessage({ id: messageCounter.current, text });
  }, []);

  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), ADDED_MS);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    focusStepHeading(document.getElementById(`${uid}-${currentStep}-heading`), previewRef.current, barRef.current);
  }, [uid, currentStep, focusRequest]);

  /**
   * Choosing something can change the height of what sits above the list (the
   * preview, the page heading, the step progress), and Safari does not adjust the
   * scroll position for that. Keep the chosen option where it was, then make sure
   * it is not hidden under the pinned preview or the action bar (WCAG 2.4.11).
   */
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor || !anchor.el.isConnected || typeof window.scrollBy !== 'function') return;
    if (Date.now() - anchor.at > ANCHOR_TTL_MS) return; // left over from a choice that changed nothing
    const box = anchor.el.getBoundingClientRect();
    if (box.height === 0) return; // not laid out (tests)
    let shift = box.top - anchor.top;
    if (anchor.reveal) {
      const band = visibleBand(previewRef.current, barRef.current);
      const top = box.top - shift;
      const bottom = box.bottom - shift;
      if (top < band.top) shift -= band.top - top;
      else if (bottom > band.bottom) shift += Math.min(bottom - band.bottom, top - band.top);
    }
    if (Math.abs(shift) >= 1) window.scrollBy(0, shift);
  }, [selection.personId, selection.quoteId, selection.garmentId, selection.size, expanded]);

  // Opening the full preview: bring it into view and put focus on its selected view tab.
  useLayoutEffect(() => {
    if (!expanded || !expandScrollPending.current) return;
    expandScrollPending.current = false;
    const preview = previewRef.current;
    if (!preview) return;
    if (typeof window.scrollTo === 'function' && preview.getBoundingClientRect().height > 0) {
      const top = window.scrollY + preview.getBoundingClientRect().top - SCROLL_GAP;
      window.scrollTo(0, Math.max(0, top));
    }
    preview.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, [expanded]);

  const requestHeadingFocus = useCallback(() => {
    focusPending.current = true;
    setFocusRequest((n) => n + 1);
  }, []);

  /** Remembers where an element is, so the next render can keep it in place (and in view when `reveal`). */
  const rememberPosition = (el: Element | null | undefined, reveal: boolean) => {
    anchorRef.current = el ? { el, top: el.getBoundingClientRect().top, reveal, at: Date.now() } : null;
  };

  const goTo = (target: StepId) => {
    if (!canOpenStep(target, status)) return;
    setMessage(null);
    setCartMessage(null);
    setExpanded(false);
    setStep(target);
    requestHeadingFocus();
  };

  const hint = getStepHint(currentStep, selection);
  const goNext = () => {
    if (hint) {
      announce(hint);
      return;
    }
    const nextStep = STEP_ORDER[stepIndex + 1];
    if (nextStep) goTo(nextStep);
  };
  const goBack = () => {
    const previous = STEP_ORDER[stepIndex - 1];
    if (previous) goTo(previous);
  };

  /**
   * Every choice replaces an old confirmation with the current hint, keeps the
   * chosen option in place on screen and returns to the compact pinned preview,
   * so the change shows on the shirt.
   */
  const { selectPerson: choosePerson, selectQuote: chooseQuote, selectGarment: chooseGarment, selectSize: chooseSize } = state;
  const beforeChoice = useCallback((testId: string) => {
    setMessage(null);
    setCartMessage(null);
    setJustAdded(false);
    const option = document.querySelector(`[data-testid="${testId}"]`);
    anchorRef.current = option ? { el: option, top: option.getBoundingClientRect().top, reveal: true, at: Date.now() } : null;
    if (expandedRef.current) setExpanded(false);
  }, []);
  const selectPerson = useCallback(
    (id: string) => {
      beforeChoice(`person-option-${id}`);
      choosePerson(id);
    },
    [beforeChoice, choosePerson],
  );
  const selectQuote = useCallback(
    (id: string) => {
      beforeChoice(`quote-option-${id}`);
      chooseQuote(id);
    },
    [beforeChoice, chooseQuote],
  );
  const selectGarment = useCallback(
    (id: string) => {
      beforeChoice(`garment-option-${id}`);
      chooseGarment(id);
    },
    [beforeChoice, chooseGarment],
  );
  const selectSize = useCallback(
    (size: SizeId) => {
      beforeChoice(`size-option-${size}`);
      chooseSize(size);
    },
    [beforeChoice, chooseSize],
  );

  const save = (asNew = false) => {
    if (!complete) {
      announce(getStepHint('customize', selection) ?? 'Finish your design to save it.');
      return;
    }
    const outcome = state.save({ asNew });
    if (!outcome) return;
    if (!outcome.persisted) {
      announce('Design saved for this visit only. Your browser is not letting the site save, so it will be gone when you close this tab.', true);
    } else {
      announce(outcome.kind === 'updated' ? 'Design updated' : 'Design saved', true);
    }
  };

  /**
   * Adds the finished design to the cart (the same design and size again raises its quantity).
   * Opened from the cart's "Edit design", it replaces that cart line, keeping its quantity.
   */
  const addDesignToCart = () => {
    if (!complete) {
      announce(getStepHint('customize', selection) ?? 'Finish your design to add it to your cart.');
      return;
    }
    if (editingLine) {
      const unchanged =
        editingLine.personId === complete.personId &&
        editingLine.quoteId === complete.quoteId &&
        editingLine.garmentId === complete.garmentId &&
        editingLine.size === complete.size;
      if (!unchanged) {
        const old = removeFromCart(editingLine.id);
        const result = addToCart(complete, editingLine.qty);
        if (!result.ok) {
          if (old) restoreCartLine(old);
          announce(result.reason);
          return;
        }
        setEditLineId(result.line.id);
      }
      setJustAdded(true);
      announceCart('Cart updated');
      return;
    }
    const result = addToCart(complete);
    if (!result.ok) {
      announce(result.reason);
      return;
    }
    setJustAdded(true);
    announceCart('Added to cart');
  };

  /** "Save as a new design instead" disappears once used, so focus moves to the save button (now "Update design"). */
  const saveAsNew = () => {
    save(true);
    saveButtonRef.current?.focus();
  };

  /** Short screens, where the preview is not pinned: jump back up to it (and its view tabs). */
  const showPreview = () => {
    const preview = previewRef.current;
    if (!preview) return;
    const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
    if (typeof preview.scrollIntoView === 'function') preview.scrollIntoView({ block: 'start', behavior });
    preview.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  };

  /** Phones and tablets: switch between the compact pinned preview and the full panel. */
  const toggleFullPreview = () => {
    if (expanded) {
      // The steps below keep their place on screen while the panel shrinks.
      rememberPosition(controlsRef.current, false);
      setExpanded(false);
    } else {
      expandScrollPending.current = true;
      setExpanded(true);
    }
  };

  const startNewDesign = () => {
    state.startOver();
    setEditLineId(null);
    setFilters(DEFAULT_FILTERS);
    setExpanded(false);
    announce('Started a new design');
    setStep('person');
    // The button disappears with the old design, so focus moves to the first step.
    requestHeadingFocus();
  };

  const dismissNotice = () => {
    state.dismissNotice();
    // The notice and its button disappear, so focus moves on to the current step.
    requestHeadingFocus();
  };

  const person = design?.person;
  const values: Partial<Record<StepId, string>> = {};
  if (person) values.person = person.displayName;
  if (design?.quote) values.quote = `“${truncate(design.quote.text, 42)}”`;
  if (design && status.quote) values.customize = [design.garment.name, design.size].filter(Boolean).join(' · ');

  const saveLabel = state.savedId ? 'Update design' : 'Save design';
  const nextLabel = NEXT_LABELS[currentStep];
  const hintId = `${uid}-hint`;
  const selectionNote =
    currentStep === 'person' && person
      ? `Selected: ${person.displayName}`
      : currentStep === 'quote' && design?.quote
        ? 'Quote selected.'
        : currentStep === 'customize' && complete
          ? state.savedId && !state.hasUnsavedChanges
            ? 'All changes saved on this device.'
            : 'Ready to save or add to your cart.'
          : '';

  const layoutClass = [
    'cz-layout',
    'container',
    design ? 'cz-layout--has-design' : 'cz-layout--empty',
    design && expanded ? 'cz-layout--expanded' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="cz-page" data-testid="customizer" ref={pageRef}>
      <div className={layoutClass}>
        <div className="cz-head">
          <p className="eyebrow cz-head__eyebrow">Custom T-shirt</p>
          <h1 className="cz-head__title">Design your shirt</h1>
          <p className="cz-head__intro">
            <span className="cz-head__intro-long">
              Pick one person, one of their documented quotes, then a color and size. Your design saves in this browser.
            </span>
            <span className="cz-head__intro-short">Pick a person, a quote, then a color and size.</span>
          </p>
          <div className="cz-head__meta">
            {state.savedId ? (
              <span className={`cz-pill${state.hasUnsavedChanges ? ' cz-pill--warn' : ''}`}>
                {state.hasUnsavedChanges ? 'Saved design · unsaved changes' : 'Saved design'}
              </span>
            ) : null}
            {person ? (
              <button type="button" className="cz-textbtn" onClick={startNewDesign}>
                Start a new design
              </button>
            ) : null}
          </div>
          <Notices
            notice={state.notice}
            hasDesign={Boolean(person)}
            storageAvailable={state.storageAvailable}
            onDismiss={dismissNotice}
          />
        </div>

        <div className="cz-preview" ref={previewRef}>
          <PreviewPanel
            design={design}
            view={state.view}
            onViewChange={state.setView}
            headingLevel={2}
            placeholderText={placeholderFor(design)}
          />
          {design ? (
            <button
              type="button"
              className="cz-preview__toggle"
              aria-expanded={expanded}
              onClick={toggleFullPreview}
            >
              <ExpandIcon collapse={expanded} />
              <span>{expanded ? 'Smaller preview' : 'Full preview'}</span>
            </button>
          ) : null}
        </div>

        <div className="cz-controls" ref={controlsRef}>
          <StepProgress current={currentStep} status={status} values={values} onGo={goTo} />

          {currentStep === 'person' ? (
            <PersonStep
              headingId={headingId('person')}
              selectedId={selection.personId}
              filters={filters}
              onFiltersChange={setFilters}
              onSelect={selectPerson}
            />
          ) : null}

          {currentStep === 'quote' ? (
            <QuoteStep
              headingId={headingId('quote')}
              person={person}
              selectedQuoteId={selection.quoteId}
              onSelect={selectQuote}
              onChangePerson={() => goTo('person')}
            />
          ) : null}

          {currentStep === 'customize' && design ? (
            <CustomizeStep
              headingId={headingId('customize')}
              design={design}
              onSelectGarment={selectGarment}
              onSelectSize={selectSize}
            >
              <DesignReview
                design={design}
                onAnnounce={(text) => announce(text)}
                onSaveAsNew={state.savedId && state.hasUnsavedChanges && complete ? saveAsNew : undefined}
              />
            </CustomizeStep>
          ) : null}
        </div>

        <div className="cz-actionbar" ref={barRef}>
          <div className="cz-actionbar__line">
            {design ? (
              <button type="button" className="cz-actionbar__peek" onClick={showPreview}>
                <TeeGlyph garment={design.garment.hex} ink={design.ink.hex} />
                <span className="cz-actionbar__peek-text">Preview</span>
              </button>
            ) : null}
            <div className="cz-actionbar__msg">
              <p className="cz-status" data-testid="save-status" role="status" aria-live="polite" aria-atomic="true">
                {message ? <span key={message.id}>{message.text}</span> : null}
              </p>
              {message?.savedLink ? (
                <Link className="cz-actionbar__link" to="/saved">
                  View saved designs
                </Link>
              ) : null}
              <p className="cz-status cz-status--cart" data-testid="cart-status" role="status" aria-live="polite" aria-atomic="true">
                {cartMessage ? (
                  <span key={cartMessage.id} className="cz-status__cart">
                    <CheckGlyph />
                    {cartMessage.text}
                  </span>
                ) : null}
              </p>
              {cartMessage ? (
                <Link className="cz-actionbar__link" to="/cart" data-testid="view-cart">
                  View cart ({cartCount})
                </Link>
              ) : null}
              {!message && !cartMessage ? (
                <p className={`cz-actionbar__hint${hint ? ' is-needed' : ''}`} id={hintId}>
                  {hint ?? selectionNote}
                </p>
              ) : null}
            </div>
          </div>
          <div className={`cz-actionbar__buttons${currentStep === 'customize' ? ' cz-actionbar__buttons--cart' : ''}`}>
            {stepIndex > 0 ? (
              <button type="button" className="btn btn-quiet cz-actionbar__back" onClick={goBack}>
                <span aria-hidden="true">←</span>
                <span>Back</span>
              </button>
            ) : (
              <span />
            )}
            {currentStep !== 'customize' ? (
              <button
                type="button"
                className="btn btn-primary cz-actionbar__next"
                aria-disabled={hint ? true : undefined}
                aria-describedby={hint && !message ? hintId : undefined}
                onClick={goNext}
              >
                <span>
                  Next
                  {nextLabel ? <span className="cz-actionbar__next-detail">{`: ${nextLabel}`}</span> : null}
                </span>{' '}
                <span aria-hidden="true">→</span>
              </button>
            ) : (
              <div className="cz-actionbar__pair">
                <button
                  type="button"
                  ref={saveButtonRef}
                  className={`btn ${state.savedId && !state.hasUnsavedChanges ? 'btn-quiet' : 'btn-secondary'} cz-actionbar__save`}
                  data-testid="save-design"
                  aria-disabled={complete ? undefined : true}
                  aria-describedby={!complete && !message && !cartMessage ? hintId : undefined}
                  onClick={() => save()}
                >
                  <span>
                    {saveLabel.split(' ')[0]}{' '}
                    <span className="cz-actionbar__save-noun">{saveLabel.split(' ').slice(1).join(' ')}</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`btn btn-primary cz-actionbar__cart${justAdded ? ' is-added' : ''}`}
                  data-testid="add-to-cart"
                  aria-disabled={complete ? undefined : true}
                  aria-describedby={!complete && !message && !cartMessage ? hintId : undefined}
                  onClick={addDesignToCart}
                >
                  {justAdded ? <CheckGlyph /> : <CartGlyph />}
                  <span>{editingLine ? 'Update cart' : 'Add to cart'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CartGlyph() {
  return (
    <svg className="cz-btn-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 8h14l-1 12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 8z" />
      <path d="M9 10V7a3 3 0 0 1 6 0v3" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg className="cz-btn-icon cz-btn-icon--check" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** Tiny tee in the current garment color with a stroke of the print ink, for the phone preview button. */
function TeeGlyph({ garment, ink }: { garment?: string; ink?: string }) {
  return (
    <svg className="cz-teeglyph" viewBox="0 0 32 28" width="30" height="26" aria-hidden="true" focusable="false">
      <path
        d="M11 2.5 3 6.6l2.8 6.2 3.7-1.5V26h13V11.3l3.7 1.5L29 6.6l-8-4.1c-.7 2-2.6 3.3-5 3.3s-4.3-1.3-5-3.3z"
        fill={garment ?? '#dccbb0'}
        stroke="rgba(37, 34, 32, 0.55)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {ink ? <rect x="12" y="10" width="8" height="2.2" rx="1.1" fill={ink} /> : null}
      {ink ? <rect x="13.5" y="14" width="5" height="1.6" rx="0.8" fill={ink} opacity="0.8" /> : null}
    </svg>
  );
}

/** Four corner arrows pointing out (open the full preview) or in (back to the compact one). */
function ExpandIcon({ collapse }: { collapse: boolean }) {
  return (
    <svg
      className="cz-preview__toggle-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {collapse ? (
        <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
      ) : (
        <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      )}
    </svg>
  );
}

function Notices({
  notice,
  hasDesign,
  storageAvailable,
  onDismiss,
}: {
  notice?: 'saved-missing' | 'saved-outdated';
  hasDesign: boolean;
  storageAvailable: boolean;
  onDismiss: () => void;
}) {
  if (!notice && storageAvailable) return null;
  return (
    <div className="cz-notices">
      {notice ? (
        <div className="cz-notice" role="note">
          <p>
            {notice === 'saved-missing'
              ? `We could not find that saved design in this browser. Saved designs stay on the device where they were made${
                  hasDesign ? ', so saving now creates a new one' : ''
                }.`
              : 'This saved design uses a person or quote that is no longer in our catalog. Choose again, then update it.'}
          </p>
          <button type="button" className="cz-textbtn" onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      ) : null}
      {!storageAvailable ? (
        <div className="cz-notice" role="note">
          <p>
            This browser is not letting the site save right now (storage may be blocked or full), so your draft and
            saved designs last only until you close this tab.
          </p>
        </div>
      ) : null}
    </div>
  );
}
