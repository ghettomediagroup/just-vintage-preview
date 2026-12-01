/** Small shared admin pieces: status pill, demo badge, loading and error states, money swatch, clipboard. */
import type { ReactNode } from 'react';
import type { OrderStatus } from '../../types/commerce';
import { errorMessage, isNetworkError } from './adminContext';
import { STATUS_LABEL } from './format';

export function StatusPill({ status, className }: { status: OrderStatus; className?: string }) {
  return (
    <span className={`adm-pill adm-pill--${status}${className ? ` ${className}` : ''}`} data-testid="status-pill" data-status={status}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function DemoBadge() {
  return (
    <span className="adm-demo" data-testid="demo-badge" title="Demo order: no card was charged">
      Demo
    </span>
  );
}

export function Loading({ children = 'Loading…' }: { children?: ReactNode }) {
  return (
    <p className="adm-loading" role="status">
      <span className="adm-spinner" aria-hidden="true" />
      {children}
    </p>
  );
}

/** An error with a Try again button. Network errors get a plain explanation. */
export function LoadError({ error, onRetry, what = 'this page' }: { error: unknown; onRetry: () => void; what?: string }) {
  return (
    <div className="adm-alert adm-alert--error adm-load-error" role="alert">
      <p>
        <strong>{isNetworkError(error) ? 'No connection to the store.' : `Could not load ${what}.`}</strong> {errorMessage(error)}
      </p>
      <button type="button" className="btn btn-secondary btn-small" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function Swatch({ hex, label }: { hex: string; label?: string }) {
  return (
    <span className="adm-swatch" style={{ backgroundColor: hex }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
  );
}

/** Copies text. Uses the Clipboard API, then a hidden text area; returns false when both fail. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the older method */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand?.('copy') ?? false;
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
