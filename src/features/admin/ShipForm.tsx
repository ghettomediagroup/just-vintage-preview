/** Carrier and tracking number, used when marking an order shipped and to edit tracking later. */
import { useId, useRef, useState, type FormEvent } from 'react';
import type { Tracking } from '../../types/commerce';
import { CARRIERS } from './format';

export type CarrierChoice = (typeof CARRIERS)[number] | 'Other';

export interface ShipValues {
  carrier: CarrierChoice;
  /** Carrier name when "Other" is chosen. */
  otherCarrier: string;
  trackingNumber: string;
  trackingUrl: string;
}

export type ShipErrors = Partial<Record<'otherCarrier' | 'trackingNumber' | 'trackingUrl', string>>;

export interface ShipPatch {
  carrier: string;
  trackingNumber: string;
  trackingUrl?: string;
}

export function initialShipValues(tracking?: Tracking): ShipValues {
  if (!tracking) return { carrier: 'USPS', otherCarrier: '', trackingNumber: '', trackingUrl: '' };
  const known = CARRIERS.find((c) => c.toLowerCase() === tracking.carrier.trim().toLowerCase());
  return {
    carrier: known ?? 'Other',
    otherCarrier: known ? '' : tracking.carrier,
    trackingNumber: tracking.number,
    // The store builds the link for the big three carriers, so only a custom carrier keeps its own link.
    trackingUrl: known ? '' : (tracking.url ?? ''),
  };
}

function isSecureWebAddress(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.');
  } catch {
    return false;
  }
}

export function validateShipment(values: ShipValues): ShipErrors {
  const errors: ShipErrors = {};
  // The store keeps tracking numbers as 4 to 60 letters, digits or dashes, with spaces removed.
  const number = values.trackingNumber.replace(/\s+/g, '');
  if (values.carrier === 'Other' && !values.otherCarrier.trim()) errors.otherCarrier = 'Enter the carrier name.';
  else if (values.carrier === 'Other' && values.otherCarrier.trim().length > 40) errors.otherCarrier = 'Keep the carrier name under 40 characters.';
  if (!number) errors.trackingNumber = 'Enter the tracking number.';
  else if (!/^[A-Za-z0-9-]+$/.test(number)) errors.trackingNumber = 'Use only letters, numbers and dashes.';
  else if (number.length < 4) errors.trackingNumber = 'That tracking number is too short.';
  else if (number.length > 60) errors.trackingNumber = 'That tracking number is too long.';
  const url = values.trackingUrl.trim();
  if (url && !isSecureWebAddress(url)) errors.trackingUrl = 'Enter a full web address starting with https://, or leave it blank.';
  else if (url.length > 500) errors.trackingUrl = 'That web address is too long.';
  return errors;
}

/** What goes to the API: the carrier's name, the number without spaces, and the link when given. */
export function shipPatch(values: ShipValues): ShipPatch {
  const carrier = values.carrier === 'Other' ? values.otherCarrier.trim() : values.carrier;
  const url = values.trackingUrl.trim();
  return { carrier, trackingNumber: values.trackingNumber.replace(/\s+/g, '').toUpperCase(), ...(url ? { trackingUrl: url } : {}) };
}

export interface ShipFormProps {
  tracking?: Tracking;
  submitLabel: string;
  busy: boolean;
  serverError?: string | null;
  onSubmit: (patch: ShipPatch) => void;
  onCancel: () => void;
}

export function ShipForm({ tracking, submitLabel, busy, serverError, onSubmit, onCancel }: ShipFormProps) {
  const [values, setValues] = useState<ShipValues>(() => initialShipValues(tracking));
  const [errors, setErrors] = useState<ShipErrors>({});
  const id = useId();
  const refs = {
    otherCarrier: useRef<HTMLInputElement>(null),
    trackingNumber: useRef<HTMLInputElement>(null),
    trackingUrl: useRef<HTMLInputElement>(null),
  };

  function set<K extends keyof ShipValues>(key: K, value: ShipValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    if (key in errors) setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = validateShipment(values);
    setErrors(found);
    const first = (['otherCarrier', 'trackingNumber', 'trackingUrl'] as const).find((k) => found[k]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    onSubmit(shipPatch(values));
  }

  const err = (key: keyof ShipErrors) =>
    errors[key] ? (
      <p id={`${id}-${key}-error`} className="adm-field__error">
        {errors[key]}
      </p>
    ) : null;
  const describedBy = (key: keyof ShipErrors, hint?: string) =>
    [hint, errors[key] ? `${id}-${key}-error` : undefined].filter(Boolean).join(' ') || undefined;
  const builtLink = values.carrier !== 'Other';

  return (
    <form className="adm-form" onSubmit={submit} noValidate data-testid="ship-form">
      <div className="adm-field">
        <label htmlFor={`${id}-carrier`} className="adm-label">
          Carrier
        </label>
        <select
          id={`${id}-carrier`}
          className="adm-input adm-select"
          value={values.carrier}
          onChange={(e) => set('carrier', e.target.value as CarrierChoice)}
          disabled={busy}
          data-testid="ship-carrier"
        >
          {CARRIERS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value="Other">Other</option>
        </select>
      </div>

      {values.carrier === 'Other' && (
        <div className="adm-field">
          <label htmlFor={`${id}-other`} className="adm-label">
            Carrier name
          </label>
          <input
            ref={refs.otherCarrier}
            id={`${id}-other`}
            className="adm-input"
            value={values.otherCarrier}
            onChange={(e) => set('otherCarrier', e.target.value)}
            aria-invalid={errors.otherCarrier ? true : undefined}
            aria-describedby={describedBy('otherCarrier')}
            autoComplete="off"
            disabled={busy}
            data-testid="ship-other-carrier"
          />
          {err('otherCarrier')}
        </div>
      )}

      <div className="adm-field">
        <label htmlFor={`${id}-number`} className="adm-label">
          Tracking number <span className="adm-required">(required)</span>
        </label>
        <input
          ref={refs.trackingNumber}
          id={`${id}-number`}
          className="adm-input adm-mono"
          value={values.trackingNumber}
          onChange={(e) => set('trackingNumber', e.target.value)}
          aria-invalid={errors.trackingNumber ? true : undefined}
          aria-describedby={describedBy('trackingNumber')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={busy}
          data-testid="ship-number"
        />
        {err('trackingNumber')}
      </div>

      <div className="adm-field">
        <label htmlFor={`${id}-url`} className="adm-label">
          Tracking link <span className="adm-optional">(optional)</span>
        </label>
        <p id={`${id}-url-hint`} className="adm-field__hint">
          {builtLink ? `Leave blank and the store builds the ${values.carrier} tracking link.` : 'Paste the carrier’s tracking page, if it has one.'}
        </p>
        <input
          ref={refs.trackingUrl}
          id={`${id}-url`}
          className="adm-input"
          type="url"
          inputMode="url"
          value={values.trackingUrl}
          onChange={(e) => set('trackingUrl', e.target.value)}
          aria-invalid={errors.trackingUrl ? true : undefined}
          aria-describedby={describedBy('trackingUrl', `${id}-url-hint`)}
          autoComplete="off"
          spellCheck={false}
          placeholder="https://"
          disabled={busy}
          data-testid="ship-url"
        />
        {err('trackingUrl')}
      </div>

      {serverError && (
        <p className="adm-alert adm-alert--error" role="alert">
          {serverError}
        </p>
      )}

      <div className="adm-dialog__actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
          Go back
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} data-testid="ship-submit">
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
