/**
 * Saved designs (route /saved). Designs live in this browser only. Each one
 * can be reopened in the customizer, copied as a summary, or deleted with undo.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { getCollection, getGarment, getPerson, getQuote, getQuoteTypeLabel, isQuoteCompatible } from '../../data/catalog';
import { addToCart } from '../../lib/cart';
import { buildDesignPath } from '../../lib/designUrl';
import { resolveDesign } from '../../lib/resolveDesign';
import { deleteSavedDesign, isStorageAvailable, restoreSavedDesign, useSavedDesigns } from '../../lib/storage';
import { attributionFor, buildDesignShareUrl, buildDesignSummary, completeSelection } from '../../lib/summary';
import { ShirtPreview } from '../../preview';
import type { ResolvedDesign, SavedDesign } from '../../types/catalog';
import { copyText } from './clipboard';
import { COPY_BLOCKED_MESSAGE } from './DesignReview';
import './saved.css';

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : dateFormat.format(date);
}

/** Escapes a value for use inside a double-quoted attribute selector. */
function attrValue(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

/** Why a saved design can no longer be shown, or null when it is fine. */
export function savedDesignProblem(saved: SavedDesign): 'person' | 'quote' | null {
  const person = getPerson(saved.personId);
  if (!person) return 'person';
  const quote = getQuote(saved.quoteId);
  if (!quote || !isQuoteCompatible(person, quote)) return 'quote';
  return null;
}

/** Short name used in messages: the person, or a neutral fallback. */
function designName(saved: SavedDesign): string {
  const person = getPerson(saved.personId);
  return person ? `the ${person.displayName} design` : 'the design';
}

interface Deleted {
  design: SavedDesign;
  name: string;
}

interface Status {
  id: number;
  text: string;
  /** Show a link to the cart next to the message. */
  cartLink?: boolean;
}

export function SavedPage() {
  const uid = useId();
  const saved = useSavedDesigns();
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [fallback, setFallback] = useState<{ id: string; text: string } | null>(null);
  const counter = useRef(0);
  const undoRef = useRef<HTMLButtonElement>(null);
  const focusAfterUndo = useRef<string | null>(null);

  const announce = (text: string, cartLink = false) => {
    counter.current += 1;
    setStatus({ id: counter.current, text, cartLink });
  };

  const onAddToCart = (design: SavedDesign, resolved: ResolvedDesign) => {
    const selection = completeSelection(resolved);
    if (!selection) return;
    const result = addToCart(selection);
    if (!result.ok) {
      announce(result.reason);
      return;
    }
    announce(`Added ${designName(design)} to your cart.`, true);
  };

  useEffect(() => {
    if (deleted) undoRef.current?.focus();
  }, [deleted]);

  useEffect(() => {
    const id = focusAfterUndo.current;
    if (!id) return;
    focusAfterUndo.current = null;
    const target =
      document.querySelector<HTMLElement>(`[data-testid="saved-open-${attrValue(id)}"]`) ??
      document.querySelector<HTMLElement>(`[data-testid="saved-delete-${attrValue(id)}"]`);
    target?.focus();
  }, [saved]);

  const onDelete = (design: SavedDesign) => {
    const name = designName(design);
    const removed = deleteSavedDesign(design.id);
    if (!removed) return;
    if (fallback?.id === design.id) setFallback(null);
    setDeleted({ design: removed, name });
    announce(`Deleted ${name}.`);
  };

  const onUndo = () => {
    if (!deleted) return;
    restoreSavedDesign(deleted.design);
    focusAfterUndo.current = deleted.design.id;
    announce(`Restored ${deleted.name}.`);
    setDeleted(null);
  };

  const onCopy = async (design: SavedDesign, resolved: ResolvedDesign) => {
    const summary = buildDesignSummary(resolved, { shareUrl: buildDesignShareUrl(resolved) });
    if (await copyText(summary)) {
      setFallback(null);
      announce('Summary copied');
    } else {
      setFallback({ id: design.id, text: summary });
      announce(COPY_BLOCKED_MESSAGE);
    }
  };

  return (
    <div className="sv-page container">
      <div className="sv-head">
        <p className="eyebrow">Kept in this browser</p>
        <h1 className="sv-head__title">Saved designs</h1>
        <p className="sv-head__intro">
          Designs you save stay on this device. Open one to keep editing, copy its summary to share, or delete it.
        </p>
        {!isStorageAvailable() ? (
          <p className="sv-head__warn">
            This browser is not letting the site save right now (storage may be blocked or full), so saved designs
            last only until you close this tab.
          </p>
        ) : null}
      </div>

      <div className="sv-toast">
        <p className="sv-toast__text" role="status" aria-live="polite" aria-atomic="true" data-testid="saved-status">
          {status ? <span key={status.id}>{status.text}</span> : null}
        </p>
        {status?.cartLink ? (
          <Link className="btn btn-secondary btn-small sv-toast__cart" to="/cart">
            View cart
          </Link>
        ) : null}
        {deleted ? (
          <button type="button" className="btn btn-secondary sv-toast__undo" ref={undoRef} onClick={onUndo}>
            Undo delete
          </button>
        ) : null}
      </div>

      {saved.length === 0 ? (
        <div className="sv-empty">
          <svg className="sv-empty__icon" viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" focusable="false">
            <path
              d="M8 3l-5 3 2 5 3-1v11h8V10l3 1 2-5-5-3c-.5 1.6-2 2.6-4 2.6S8.5 4.6 8 3z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
          <h2 className="sv-empty__title">No saved designs yet</h2>
          <p>Pick a person and one of their documented quotes, choose a color and size, then save it here.</p>
          <Link className="btn btn-primary" to="/design">
            Design your shirt
          </Link>
        </div>
      ) : (
        <>
          <p className="sv-count">
            {saved.length} saved {saved.length === 1 ? 'design' : 'designs'}
          </p>
          <ul className="sv-list" data-testid="saved-list" role="list" aria-label="Saved designs">
            {saved.map((design) => (
              <SavedItem
                key={design.id}
                uid={uid}
                saved={design}
                fallbackText={fallback?.id === design.id ? fallback.text : undefined}
                onCopy={onCopy}
                onDelete={onDelete}
                onAddToCart={onAddToCart}
                onCloseFallback={() => setFallback(null)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

interface SavedItemProps {
  uid: string;
  saved: SavedDesign;
  fallbackText?: string;
  onCopy: (saved: SavedDesign, resolved: ResolvedDesign) => void;
  onDelete: (saved: SavedDesign) => void;
  onAddToCart: (saved: SavedDesign, resolved: ResolvedDesign) => void;
  onCloseFallback: () => void;
}

function SavedItem({ uid, saved, fallbackText, onCopy, onDelete, onAddToCart, onCloseFallback }: SavedItemProps) {
  const problem = savedDesignProblem(saved);
  const resolved = useMemo(() => (problem === 'person' ? null : resolveDesign(saved)), [problem, saved]);
  const headingId = `${uid}-saved-${saved.id}`;
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);

  /** The fallback disappears with its button, so focus goes back to this design's Copy summary button. */
  const closeFallback = () => {
    onCloseFallback();
    copyRef.current?.focus();
  };
  const savedOn = formatDate(saved.updatedAt);
  const wasUpdated = saved.updatedAt !== saved.createdAt;

  useEffect(() => {
    if (fallbackText) fallbackRef.current?.select();
  }, [fallbackText]);

  if (!resolved) {
    return (
      <li className="sv-item sv-item--broken" data-testid={`saved-item-${saved.id}`} aria-labelledby={headingId}>
        <div className="sv-item__thumb sv-item__thumb--missing" aria-hidden="true">
          <span>?</span>
        </div>
        <div className="sv-item__body">
          <h2 className="sv-item__name" id={headingId}>
            Design no longer available
          </h2>
          <p className="sv-item__problem">
            This saved design features someone who is no longer in our catalog, so it cannot be shown or reopened.
          </p>
          <p className="sv-item__date">Saved {savedOn}</p>
          <div className="sv-item__actions">
            <button
              type="button"
              className="btn btn-quiet"
              data-testid={`saved-delete-${saved.id}`}
              onClick={() => onDelete(saved)}
            >
              Delete <span className="visually-hidden">unavailable design</span>
            </button>
          </div>
        </div>
      </li>
    );
  }

  const { person, quote, organization, garment, size } = resolved;
  const missingGarment = !getGarment(saved.garmentId) || garment.id !== saved.garmentId;
  const context = organization
    ? `${organization.name} · ${organization.greekLetters}`
    : getCollection(person.collection).name;
  const openPath = buildDesignPath(
    { personId: saved.personId, quoteId: quote?.id, garmentId: saved.garmentId, size: saved.size },
    { savedId: saved.id },
  );
  const isSlogan = quote?.type === 'organization-slogan';

  return (
    <li className="sv-item" data-testid={`saved-item-${saved.id}`} aria-labelledby={headingId}>
      <Link
        className="sv-item__thumb"
        to={openPath}
        tabIndex={-1}
        aria-hidden="true"
        style={{ '--garment': garment.hex } as CSSProperties}
      >
        <ShirtPreview design={resolved} view="front" variant="thumb" />
      </Link>
      <div className="sv-item__body">
        <h2 className="sv-item__name" id={headingId}>
          {person.displayName}
        </h2>
        <p className="sv-item__context">{context}</p>

        {quote ? (
          <figure className="sv-item__quote">
            <blockquote>
              <p>“{quote.text}”</p>
            </blockquote>
            <figcaption>
              {isSlogan ? (
                <>
                  <span className="sv-item__label">{getQuoteTypeLabel(quote)}</span> · {attributionFor({ person, quote })}
                </>
              ) : (
                <>
                  {person.displayName} · {getQuoteTypeLabel(quote)}
                </>
              )}
            </figcaption>
          </figure>
        ) : (
          <p className="sv-item__problem">
            The quote on this design is no longer in our catalog. Open it to choose another quote by{' '}
            {person.displayName}.
          </p>
        )}

        <dl className="sv-item__facts">
          <div>
            <dt>Color</dt>
            <dd>
              <span className="sv-swatch" style={{ '--swatch': garment.hex } as CSSProperties} aria-hidden="true" />
              {garment.name}
            </dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{size ?? 'Not chosen'}</dd>
          </div>
          <div>
            <dt>{wasUpdated ? 'Updated' : 'Saved'}</dt>
            <dd>
              <time dateTime={saved.updatedAt}>{savedOn}</time>
            </dd>
          </div>
        </dl>
        {missingGarment ? (
          <p className="sv-item__note">The original color is no longer offered, so the approved color is shown.</p>
        ) : null}

        <div className="sv-item__actions">
          {quote && size ? (
            <button
              type="button"
              className="btn btn-primary"
              data-testid={`saved-add-${saved.id}`}
              onClick={() => onAddToCart(saved, resolved)}
            >
              Add to cart<span className="visually-hidden">: {person.displayName} design</span>
            </button>
          ) : null}
          <Link
            className={`btn ${quote && size ? 'btn-secondary' : 'btn-primary'}`}
            to={openPath}
            data-testid={`saved-open-${saved.id}`}
          >
            Open <span className="visually-hidden">{person.displayName} design</span>
          </Link>
          {quote ? (
            <button type="button" className="btn btn-quiet" ref={copyRef} onClick={() => onCopy(saved, resolved)}>
              Copy summary <span className="visually-hidden">for the {person.displayName} design</span>
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-quiet"
            data-testid={`saved-delete-${saved.id}`}
            onClick={() => onDelete(saved)}
          >
            Delete <span className="visually-hidden">{person.displayName} design</span>
          </button>
        </div>

        {fallbackText ? (
          <div className="sv-item__fallback">
            <label className="sv-item__fallback-label" htmlFor={`${headingId}-fallback`}>
              Design summary: select the text and copy it
            </label>
            <textarea
              id={`${headingId}-fallback`}
              ref={fallbackRef}
              readOnly
              value={fallbackText}
              rows={Math.min(16, fallbackText.split('\n').length + 1)}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button type="button" className="sv-textbtn" onClick={closeFallback}>
              Hide this text
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
