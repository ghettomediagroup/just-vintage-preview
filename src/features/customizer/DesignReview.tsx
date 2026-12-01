import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { buildDesignShareUrl, buildDesignSummary, buildShareText } from '../../lib/summary';
import type { ResolvedDesign } from '../../types/catalog';
import { copyText, shareLink } from './clipboard';

export interface DesignReviewProps {
  design: ResolvedDesign;
  /** Announces a short message in the page's polite live region. */
  onAnnounce: (text: string) => void;
  /** Offered while a saved design is open and has changes, so both versions can be kept. */
  onSaveAsNew?: () => void;
}

type ShareAction = 'summary' | 'link' | 'share';

interface Fallback {
  label: string;
  text: string;
  /** The button that opened the fallback; focus returns to it when the fallback closes. */
  from: ShareAction;
}

export const COPY_BLOCKED_MESSAGE = 'Copying is blocked in this browser. The text is selected below so you can copy it yourself.';

/** Plain-text summary plus Copy summary, Copy link and Share, with a manual-copy fallback. */
export function DesignReview({ design, onAnnounce, onSaveAsNew }: DesignReviewProps) {
  const uid = useId();
  const headingId = `${uid}-heading`;
  const fallbackId = `${uid}-fallback`;
  const shareUrl = useMemo(() => buildDesignShareUrl(design), [design]);
  const summary = useMemo(() => buildDesignSummary(design, { shareUrl }), [design, shareUrl]);
  const [fallback, setFallback] = useState<Fallback | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const buttonRefs = useRef<Partial<Record<ShareAction, HTMLButtonElement | null>>>({});

  // A new design makes an open fallback stale.
  useEffect(() => setFallback(null), [summary]);

  useEffect(() => {
    if (!fallback) return;
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    area.select();
  }, [fallback]);

  const copy = async (text: string, success: string, label: string, from: ShareAction) => {
    if (await copyText(text)) {
      setFallback(null);
      onAnnounce(success);
      return;
    }
    setFallback({ label, text, from });
    onAnnounce(COPY_BLOCKED_MESSAGE);
  };

  const copySummary = () => copy(summary, 'Summary copied', 'Design summary', 'summary');
  const copyLink = () => copy(shareUrl, 'Link copied', 'Design link', 'link');

  const share = async () => {
    const result = await shareLink({ title: 'Just Vintage, Not Forgotten', text: buildShareText(design), url: shareUrl });
    if (result === 'shared') onAnnounce('Design shared');
    else if (result === 'cancelled') onAnnounce('Sharing cancelled');
    else await copy(shareUrl, 'Sharing is not available here, so the link was copied instead', 'Design link', 'share');
  };

  /** The fallback disappears with its button, so focus goes back to the button that opened it. */
  const hideFallback = () => {
    const from = fallback?.from ?? 'summary';
    setFallback(null);
    buttonRefs.current[from]?.focus();
  };

  return (
    <section className="cz-review" aria-labelledby={headingId}>
      <h3 id={headingId} className="cz-review__title">
        Share your design
      </h3>
      <p className="cz-review__help">
        Copy a plain-text summary, or a link that reopens this design on any device.
      </p>

      <div className="cz-share">
        <button
          type="button"
          className="btn btn-quiet cz-share__btn"
          data-testid="copy-summary"
          ref={(el) => {
            buttonRefs.current.summary = el;
          }}
          onClick={copySummary}
        >
          <CopyIcon /> Copy summary
        </button>
        <button
          type="button"
          className="btn btn-quiet cz-share__btn"
          data-testid="copy-link"
          ref={(el) => {
            buttonRefs.current.link = el;
          }}
          onClick={copyLink}
        >
          <LinkIcon /> Copy link
        </button>
        <button
          type="button"
          className="btn btn-quiet cz-share__btn"
          data-testid="share-design"
          ref={(el) => {
            buttonRefs.current.share = el;
          }}
          onClick={share}
        >
          <ShareIcon /> Share
        </button>
      </div>

      {fallback ? (
        <div className="cz-fallback">
          <label className="cz-label" htmlFor={fallbackId}>
            {fallback.label}: select the text and copy it
          </label>
          <textarea
            id={fallbackId}
            ref={textareaRef}
            className="cz-fallback__text"
            readOnly
            value={fallback.text}
            rows={Math.min(16, fallback.text.split('\n').length + 1)}
            onFocus={(event) => event.currentTarget.select()}
          />
          <button type="button" className="cz-textbtn" onClick={hideFallback}>
            Hide this text
          </button>
        </div>
      ) : null}

      <details className="cz-summary" data-testid="design-summary">
        <summary className="cz-summary__toggle">Show the plain-text summary</summary>
        <pre className="cz-summary__text">{summary}</pre>
      </details>

      {onSaveAsNew ? (
        <p className="cz-review__saveas">
          Updating replaces the design you saved earlier.{' '}
          <button type="button" className="cz-textbtn" onClick={onSaveAsNew}>
            Save as a new design instead
          </button>
        </p>
      ) : null}
    </section>
  );
}

function iconProps() {
  return {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  };
}

function CopyIcon() {
  return (
    <svg {...iconProps()}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a1 1 0 0 1 1-1h10" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg {...iconProps()}>
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" />
    </svg>
  );
}
