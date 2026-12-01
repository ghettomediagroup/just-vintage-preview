/**
 * Modal dialog for confirmations and the ship form. Keyboard operable: focus moves into the
 * dialog, Tab stays inside it, Escape closes it, and focus returns to the control that opened it.
 * The rest of the page is made inert while it is open.
 */
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

export interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Element to focus first. Defaults to the first focusable element. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Shown under the title, read with it. */
  description?: ReactNode;
  tone?: 'default' | 'danger';
  /** Blocks closing (Escape, backdrop) while a request is in flight. */
  busy?: boolean;
  /** Where focus goes on close. Defaults to the element that had focus when the dialog opened. */
  returnFocusRef?: RefObject<HTMLElement | null>;
  testId?: string;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  title,
  onClose,
  children,
  initialFocusRef,
  description,
  tone = 'default',
  busy = false,
  returnFocusRef,
  testId,
}: DialogProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const returnRef = useRef(returnFocusRef);
  returnRef.current = returnFocusRef;

  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const opener = active && active !== document.body ? active : null;
    const panel = panelRef.current;
    const host = panel?.closest('.adm-dialog-host');

    // Everything else on the page is inert while the dialog is open.
    const others = Array.from(document.body.children).filter((el) => el !== host && !el.hasAttribute('inert'));
    others.forEach((el) => el.setAttribute('inert', ''));
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const first = initialFocusRef?.current ?? panel?.querySelector<HTMLElement>(FOCUSABLE) ?? panel;
    first?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!busyRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const firstItem = items[0]!;
      const lastItem = items[items.length - 1]!;
      if (event.shiftKey && (document.activeElement === firstItem || !panel.contains(document.activeElement))) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (document.activeElement === lastItem || !panel.contains(document.activeElement))) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      others.forEach((el) => el.removeAttribute('inert'));
      document.body.style.overflow = previousOverflow;
      const target = returnRef.current?.current ?? opener;
      if (target && document.contains(target)) target.focus();
    };
    // Runs once per opening; the latest callbacks are read through refs.
  }, []);

  return createPortal(
    <div className="adm-dialog-host">
      <div
        className="adm-dialog-backdrop"
        onClick={() => {
          if (!busyRef.current) onCloseRef.current();
        }}
      />
      <div
        ref={panelRef}
        className={`adm-dialog adm-dialog--${tone}`}
        role={tone === 'danger' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        data-testid={testId}
      >
        <h2 id={titleId} className="adm-dialog__title">
          {title}
        </h2>
        {description && (
          <div id={descId} className="adm-dialog__desc">
            {description}
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmDialogProps {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  busy?: boolean;
  error?: string | null;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onClose: () => void;
}

/** A yes or no question. The safe choice takes focus first for destructive actions. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Go back',
  tone = 'default',
  busy = false,
  error,
  returnFocusRef,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const safeRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      title={title}
      description={description}
      onClose={onClose}
      tone={tone}
      busy={busy}
      initialFocusRef={tone === 'danger' ? safeRef : confirmRef}
      returnFocusRef={returnFocusRef}
      testId="confirm-dialog"
    >
      {error && (
        <p className="adm-alert adm-alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="adm-dialog__actions">
        <button ref={safeRef} type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>
          {cancelLabel}
        </button>
        <button
          ref={confirmRef}
          type="button"
          className={`btn ${tone === 'danger' ? 'adm-btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
          disabled={busy}
          aria-busy={busy || undefined}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
