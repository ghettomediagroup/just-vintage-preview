/**
 * The message at the top of checkout: how this store takes orders right now, or why it cannot.
 */
import { useState } from 'react';
import { LockGlyph } from './CheckoutForm';
import type { UseStoreConfig } from './useStoreConfig';

export const MODE_COPY = {
  demo: {
    title: 'Preview store: no card is charged.',
    body: 'Orders placed here are demo orders.',
  },
  request: {
    title: 'We will email you a secure payment link to confirm your order.',
    body: 'Nothing is charged today. Printing starts once the order is paid.',
  },
  stripe: {
    title: 'Secure card payment by Stripe.',
    body: 'Continue to Stripe’s checkout page to enter your shipping address and card.',
  },
  paused: {
    title: 'Ordering is paused right now.',
    body: 'Your cart stays saved in this browser, so you can check out when ordering reopens.',
  },
  offline: {
    title: 'Ordering is not available on this copy of the site.',
    body: 'We could not reach the store. Prices are shown, and your cart stays saved in this browser.',
  },
} as const;

export function ModeBanner({ store }: { store: UseStoreConfig }) {
  const [retrying, setRetrying] = useState(false);
  const kind = store.offline ? 'offline' : !store.config.acceptingOrders ? 'paused' : store.effectiveMode;
  const copy = MODE_COPY[kind];
  const blocked = kind === 'offline' || kind === 'paused';

  const retry = async () => {
    setRetrying(true);
    try {
      await store.reload();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      className={`mode-banner mode-banner--${kind}`}
      data-testid="checkout-mode"
      data-mode={kind}
      role={blocked ? 'note' : undefined}
    >
      <span className="mode-banner__icon" aria-hidden="true">
        {kind === 'stripe' ? <LockGlyph /> : blocked ? <PauseGlyph /> : <InfoGlyph />}
      </span>
      <div className="mode-banner__text">
        <p>
          <strong className="mode-banner__title">{copy.title}</strong> <span className="mode-banner__body">{copy.body}</span>
        </p>
        {kind === 'offline' ? (
          <button type="button" className="btn btn-secondary btn-small mode-banner__retry" onClick={retry} aria-disabled={retrying || undefined}>
            {retrying ? 'Trying again…' : 'Try again'}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function InfoGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </svg>
  );
}

function PauseGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M10 9v6M14 9v6" />
    </svg>
  );
}
