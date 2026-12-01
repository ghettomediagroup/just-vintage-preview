/**
 * Store settings: how checkout works (demo, request, Stripe), whether orders are accepted, and
 * prices. Prices are typed in dollars and sent in cents; sales tax is typed in percent and sent
 * in basis points. Checked here first (and with pricingError), then by the server.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../lib/api';
import { cartTotals, pricingError, unitPriceCents } from '../../lib/pricing';
import type { SizeId } from '../../types/catalog';
import type { PaymentMode, PricingSettings, StoreSettings } from '../../types/commerce';
import { errorMessage, SessionExpiredError, useAdmin, useAdminData, usePageHeading } from './adminContext';
import { money, SIZE_ORDER } from './format';
import { LoadError, Loading } from './ui';

type ServerSettings = StoreSettings & { stripeConfigured: boolean; emailConfigured: boolean };

export interface SettingsForm {
  mode: PaymentMode;
  acceptingOrders: boolean;
  basePrice: string;
  upcharges: Record<SizeId, string>;
  shippingFlat: string;
  freeShippingAt: string;
  taxPercent: string;
  productionTimeText: string;
}

type FieldKey = 'basePrice' | `upcharge-${SizeId}` | 'shippingFlat' | 'freeShippingAt' | 'taxPercent' | 'productionTimeText';
export type SettingsErrors = Partial<Record<FieldKey, string>>;

const MAX_CENTS = 100000;
const TEXT_MAX = 160;

export function centsToDollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** "$34", "34.5" or "1,034.00" to cents. Null when it is not a dollar amount. */
export function parseDollars(input: string): number | null {
  const text = input.trim().replace(/^\$/, '').replace(/,/g, '').trim();
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  return Math.round(parseFloat(text) * 100);
}

/** "7.25" or "7.25%" to basis points (725). Null when it is not a percentage with up to two decimals. */
export function parsePercent(input: string): number | null {
  const text = input.trim().replace(/%$/, '').trim();
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  return Math.round(parseFloat(text) * 100);
}

export function bpsToPercent(bps: number): string {
  return String(Math.round(bps) / 100);
}

export function formFromSettings(s: StoreSettings): SettingsForm {
  const p = s.pricing;
  return {
    mode: s.mode,
    acceptingOrders: s.acceptingOrders,
    basePrice: centsToDollars(p.basePriceCents),
    upcharges: Object.fromEntries(SIZE_ORDER.map((size) => [size, centsToDollars(p.sizeUpchargeCents[size] ?? 0)])) as Record<SizeId, string>,
    shippingFlat: centsToDollars(p.shippingFlatCents),
    freeShippingAt: p.freeShippingThresholdCents === null ? '' : centsToDollars(p.freeShippingThresholdCents),
    taxPercent: bpsToPercent(p.taxBps),
    productionTimeText: p.productionTimeText,
  };
}

/** Field errors, and the settings to save when there are none. */
export function readSettingsForm(form: SettingsForm): { errors: SettingsErrors; settings: StoreSettings | null; formError: string | null } {
  const errors: SettingsErrors = {};
  const dollars = (
    key: FieldKey,
    value: string,
    opts: { blank?: number | null; blankMessage?: string; min?: number; minMessage?: string; name: string; example: string },
  ) => {
    if (value.trim() === '' && opts.blank !== undefined) return opts.blank;
    const cents = parseDollars(value);
    if (cents === null) {
      errors[key] = value.trim() === '' ? (opts.blankMessage ?? `Enter ${opts.name}.`) : `Enter ${opts.name} in dollars, like ${opts.example}.`;
      return 0;
    }
    if (opts.min !== undefined && cents < opts.min) {
      errors[key] = opts.minMessage ?? `${opts.name} is too low.`;
      return cents;
    }
    if (cents > MAX_CENTS) errors[key] = 'Keep it at $1,000.00 or less.';
    return cents;
  };

  const basePriceCents = dollars('basePrice', form.basePrice, {
    min: 100,
    minMessage: 'Shirt price must be at least $1.00.',
    name: 'the shirt price',
    example: '34.00',
  });
  const sizeUpchargeCents = Object.fromEntries(
    SIZE_ORDER.map((size) => [size, dollars(`upcharge-${size}`, form.upcharges[size], { blank: 0, name: `the ${size} upcharge`, example: '3.00' })]),
  ) as Record<SizeId, number>;
  const shippingFlatCents = dollars('shippingFlat', form.shippingFlat, {
    name: 'the shipping amount',
    blankMessage: 'Enter the shipping amount, or 0 for free shipping.',
    example: '6.95',
  });
  const freeShippingThresholdCents = dollars('freeShippingAt', form.freeShippingAt, { blank: null, name: 'the free shipping amount', example: '100.00' });

  let taxBps = 0;
  if (form.taxPercent.trim() !== '') {
    const bps = parsePercent(form.taxPercent);
    if (bps === null) errors.taxPercent = 'Enter sales tax as a percent, like 7.25, or 0.';
    else if (bps > 2000) errors.taxPercent = 'Sales tax must be between 0% and 20%.';
    else taxBps = bps;
  }

  const productionTimeText = form.productionTimeText.trim();
  if (productionTimeText.length > TEXT_MAX) errors.productionTimeText = `Keep this under ${TEXT_MAX} characters.`;

  if (Object.keys(errors).length > 0) return { errors, settings: null, formError: null };

  const pricing: PricingSettings = {
    basePriceCents: basePriceCents ?? 0,
    sizeUpchargeCents,
    shippingFlatCents: shippingFlatCents ?? 0,
    freeShippingThresholdCents,
    taxBps,
    productionTimeText,
    currency: 'usd',
  };
  const formError = pricingError(pricing);
  if (formError) return { errors, settings: null, formError };
  return { errors, settings: { mode: form.mode, acceptingOrders: form.acceptingOrders, pricing }, formError: null };
}

/** "A 2XL shirt costs $37.00; an order of two L shirts totals $74.95 with shipping $6.95." */
export function exampleLine(pricing: PricingSettings): string {
  const totals = cartTotals([{ size: 'L', qty: 2 }], pricing);
  const tax = totals.taxCents > 0 ? ` and tax ${money(totals.taxCents)}` : '';
  return `A 2XL shirt costs ${money(unitPriceCents('2XL', pricing))}; an order of two L shirts totals ${money(totals.totalCents)} with shipping ${money(totals.shippingCents)}${tax}.`;
}

const MODES: ReadonlyArray<{ id: PaymentMode; title: string; body: string }> = [
  {
    id: 'demo',
    title: 'Demo',
    body: 'Records orders without charging anyone. For previews and testing. Orders are marked Demo.',
  },
  {
    id: 'request',
    title: 'Request',
    body: 'Records the order and tells the customer you will be in touch. You send them a payment link, then mark the order paid.',
  },
  {
    id: 'stripe',
    title: 'Stripe',
    body: 'Customers pay by card at checkout through Stripe. Paid orders arrive ready to print. Needs the Stripe key on the store server.',
  },
];

function ServerStatus({ ok, title, okText, missing }: { ok: boolean; title: string; okText: string; missing: ReactNode }) {
  return (
    <li className={`adm-service ${ok ? 'is-ok' : 'is-missing'}`}>
      <span className="adm-service__dot" aria-hidden="true" />
      <div>
        <p className="adm-service__title">
          {title}: <strong>{ok ? 'Connected' : 'Not connected'}</strong>
        </p>
        <p className="adm-service__text">{ok ? okText : missing}</p>
      </div>
    </li>
  );
}

function MoneyField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  inputRef,
  placeholder,
  testId,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  inputRef: (el: HTMLInputElement | null) => void;
  placeholder?: string;
  testId: string;
}) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className="adm-field">
      <label htmlFor={id} className="adm-label">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="adm-field__hint">
          {hint}
        </p>
      )}
      <div className="adm-money">
        <span className="adm-money__sign" aria-hidden="true">
          $
        </span>
        <input
          ref={inputRef}
          id={id}
          className="adm-input adm-money__input"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          data-testid={testId}
        />
      </div>
      {error && (
        <p id={`${id}-error`} className="adm-field__error">
          {error}
        </p>
      )}
    </div>
  );
}

function SettingsEditor({ initial, onSaved }: { initial: ServerSettings; onSaved: (s: ServerSettings) => void }) {
  const { call } = useAdmin();
  const base = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [form, setForm] = useState<SettingsForm>(() => formFromSettings(initial));
  const [saved, setSaved] = useState<SettingsForm>(() => formFromSettings(initial));
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldRefs = useRef(new Map<FieldKey, HTMLInputElement | HTMLTextAreaElement | null>());
  const formErrorRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function update(patch: Partial<SettingsForm>) {
    setForm((f) => ({ ...f, ...patch }));
    setSuccess(null);
  }
  function clearError(key: FieldKey) {
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  }
  const refFor = (key: FieldKey) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    fieldRefs.current.set(key, el);
  };

  const preview = readSettingsForm(form);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSuccess(null);
    setFormError(null);
    const { errors: found, settings, formError: overall } = readSettingsForm(form);
    setErrors(found);
    const order: FieldKey[] = ['basePrice', ...SIZE_ORDER.map((s) => `upcharge-${s}` as const), 'shippingFlat', 'freeShippingAt', 'taxPercent', 'productionTimeText'];
    const first = order.find((key) => found[key]);
    if (first) {
      fieldRefs.current.get(first)?.focus();
      return;
    }
    if (!settings) {
      setFormError(overall ?? 'Check the settings and try again.');
      window.setTimeout(() => formErrorRef.current?.focus(), 0);
      return;
    }
    setBusy(true);
    try {
      const result = await call(() => api.admin.saveSettings(settings));
      const next: ServerSettings = { ...initial, ...result };
      const nextForm = formFromSettings(next);
      setForm(nextForm);
      setSaved(nextForm);
      onSaved(next);
      setSuccess('Settings saved. The store uses them right away.');
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      setFormError(`Could not save. ${errorMessage(err)}`);
      window.setTimeout(() => formErrorRef.current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  }

  const selectedMode = MODES.find((m) => m.id === form.mode)!;

  return (
    <form className="adm-form adm-settings" onSubmit={submit} noValidate data-testid="settings-form">
      <div ref={formErrorRef} tabIndex={-1} className="adm-flash-target">
        {formError && (
          <p className="adm-alert adm-alert--error" role="alert" data-testid="settings-error">
            {formError}
          </p>
        )}
      </div>

      <fieldset className="adm-panel adm-fieldset">
        <legend className="adm-panel__title">How checkout works</legend>
        <div className="adm-modes">
          {MODES.map((mode) => (
            <label key={mode.id} className={`adm-mode${form.mode === mode.id ? ' is-selected' : ''}`} data-testid={`mode-${mode.id}`}>
              <input
                type="radio"
                name="mode"
                value={mode.id}
                checked={form.mode === mode.id}
                onChange={() => update({ mode: mode.id })}
                className="adm-mode__input"
                aria-describedby={`${base}-mode-${mode.id}`}
              />
              <span className="adm-mode__title">{mode.title}</span>
              <span id={`${base}-mode-${mode.id}`} className="adm-mode__body">
                {mode.body}
              </span>
            </label>
          ))}
        </div>
        {form.mode === 'stripe' && !initial.stripeConfigured && (
          <p className="adm-alert adm-alert--warn" data-testid="stripe-warning">
            The store server has no Stripe key yet, so checkout will record orders as requests until the key is added. See Store server below.
          </p>
        )}
        {form.mode === 'demo' && (
          <p className="adm-note" data-testid="demo-note">
            Demo is on: shoppers see that ordering is a demo and nothing is charged.
          </p>
        )}
        <p className="visually-hidden" aria-live="polite">
          {selectedMode.title} selected.
        </p>
      </fieldset>

      <section className="adm-panel" aria-labelledby={`${base}-orders-title`}>
        <h2 id={`${base}-orders-title`} className="adm-panel__title">
          Orders
        </h2>
        <label className="adm-switch" data-testid="accepting-orders">
          <input
            type="checkbox"
            role="switch"
            checked={form.acceptingOrders}
            onChange={(e) => update({ acceptingOrders: e.target.checked })}
            className="adm-switch__input"
            aria-describedby={`${base}-accepting-hint`}
          />
          <span className="adm-switch__track" aria-hidden="true">
            <span className="adm-switch__thumb" />
          </span>
          <span className="adm-switch__label">
            Accepting orders <span className="adm-switch__state">{form.acceptingOrders ? 'On' : 'Off'}</span>
          </span>
        </label>
        <p id={`${base}-accepting-hint`} className="adm-field__hint">
          When off, the cart says ordering is paused and nobody can check out. Turn it off while you are away or out of shirts.
        </p>
      </section>

      <section className="adm-panel" aria-labelledby={`${base}-prices-title`}>
        <h2 id={`${base}-prices-title`} className="adm-panel__title">
          Prices
        </h2>
        <div className="adm-price-grid">
          <MoneyField
            id={`${base}-base`}
            label="Shirt price"
            hint="For one printed shirt, before any size upcharge."
            value={form.basePrice}
            onChange={(v) => {
              update({ basePrice: v });
              clearError('basePrice');
            }}
            error={errors.basePrice}
            inputRef={refFor('basePrice')}
            testId="price-base"
          />
          <MoneyField
            id={`${base}-ship`}
            label="Shipping per order"
            hint="One flat amount per order. Enter 0 for free shipping."
            value={form.shippingFlat}
            onChange={(v) => {
              update({ shippingFlat: v });
              clearError('shippingFlat');
            }}
            error={errors.shippingFlat}
            inputRef={refFor('shippingFlat')}
            testId="price-shipping"
          />
          <MoneyField
            id={`${base}-free`}
            label="Free shipping at"
            hint="Orders this size or bigger ship free. Leave blank for never."
            value={form.freeShippingAt}
            placeholder="Never"
            onChange={(v) => {
              update({ freeShippingAt: v });
              clearError('freeShippingAt');
            }}
            error={errors.freeShippingAt}
            inputRef={refFor('freeShippingAt')}
            testId="price-free-shipping"
          />
          <div className="adm-field">
            <label htmlFor={`${base}-tax`} className="adm-label">
              Sales tax
            </label>
            <p id={`${base}-tax-hint`} className="adm-field__hint">
              Percent added at checkout, like 7.25. Enter 0 to not collect tax.
            </p>
            <div className="adm-money adm-money--percent">
              <input
                ref={refFor('taxPercent')}
                id={`${base}-tax`}
                className="adm-input adm-money__input"
                inputMode="decimal"
                autoComplete="off"
                value={form.taxPercent}
                onChange={(e) => {
                  update({ taxPercent: e.target.value });
                  clearError('taxPercent');
                }}
                aria-invalid={errors.taxPercent ? true : undefined}
                aria-describedby={[`${base}-tax-hint`, errors.taxPercent ? `${base}-tax-error` : ''].filter(Boolean).join(' ')}
                data-testid="price-tax"
              />
              <span className="adm-money__sign adm-money__sign--after" aria-hidden="true">
                %
              </span>
            </div>
            {errors.taxPercent && (
              <p id={`${base}-tax-error`} className="adm-field__error">
                {errors.taxPercent}
              </p>
            )}
          </div>
        </div>

        <fieldset className="adm-fieldset adm-upcharges">
          <legend className="adm-label">Extra per shirt by size</legend>
          <p className="adm-field__hint">Added to the shirt price for that size. Leave blank or 0 for none.</p>
          <div className="adm-upcharge-grid">
            {SIZE_ORDER.map((size) => (
              <MoneyField
                key={size}
                id={`${base}-up-${size}`}
                label={size}
                value={form.upcharges[size]}
                onChange={(v) => {
                  update({ upcharges: { ...form.upcharges, [size]: v } });
                  clearError(`upcharge-${size}`);
                }}
                error={errors[`upcharge-${size}`]}
                inputRef={refFor(`upcharge-${size}`)}
                testId={`price-upcharge-${size}`}
              />
            ))}
          </div>
        </fieldset>

        <div className="adm-field">
          <label htmlFor={`${base}-time`} className="adm-label">
            Production time
          </label>
          <p id={`${base}-time-hint`} className="adm-field__hint">
            Shown to shoppers in the cart and on their order page.
          </p>
          <textarea
            ref={refFor('productionTimeText')}
            id={`${base}-time`}
            className="adm-input adm-textarea adm-textarea--short"
            rows={2}
            value={form.productionTimeText}
            maxLength={TEXT_MAX + 40}
            onChange={(e) => {
              // One line of text for shoppers: line breaks become spaces.
              update({ productionTimeText: e.target.value.replace(/\s*\n\s*/g, ' ') });
              clearError('productionTimeText');
            }}
            aria-invalid={errors.productionTimeText ? true : undefined}
            aria-describedby={[`${base}-time-hint`, `${base}-time-count`, errors.productionTimeText ? `${base}-time-error` : ''].filter(Boolean).join(' ')}
            data-testid="production-time"
          />
          <p id={`${base}-time-count`} className={`adm-field__count${form.productionTimeText.trim().length > TEXT_MAX ? ' is-over' : ''}`}>
            {form.productionTimeText.trim().length} of {TEXT_MAX} characters
          </p>
          {errors.productionTimeText && (
            <p id={`${base}-time-error`} className="adm-field__error">
              {errors.productionTimeText}
            </p>
          )}
        </div>

        <p className="adm-example" data-testid="price-example" aria-live="polite">
          {preview.settings ? exampleLine(preview.settings.pricing) : 'Fix the prices above to see an example.'}
        </p>
      </section>

      <section className="adm-panel" aria-labelledby={`${base}-server-title`} data-testid="server-status">
        <h2 id={`${base}-server-title`} className="adm-panel__title">
          Store server
        </h2>
        <ul className="adm-services" role="list">
          <ServerStatus
            ok={initial.stripeConfigured}
            title="Card payments (Stripe)"
            okText="The Stripe key is set. Stripe mode takes card payments."
            missing={
              <>
                To take cards, whoever manages the store server adds the Stripe secret key as the <code>STRIPE_SECRET_KEY</code> secret on the
                Cloudflare Worker. Until then, Stripe mode records orders as requests.
              </>
            }
          />
          <ServerStatus
            ok={initial.emailConfigured}
            title="New order emails"
            okText="You get an email when a new order comes in."
            missing={
              <>
                No email goes out for new orders, so check this admin often. To turn emails on, add the <code>RESEND_KEY</code>,{' '}
                <code>OWNER_EMAIL</code> and <code>EMAIL_FROM</code> secrets on the store server.
              </>
            }
          />
        </ul>
      </section>

      <div className={`adm-savebar${dirty ? ' is-dirty' : ''}${dirty || success ? ' is-stuck' : ''}`}>
        <div className="adm-savebar__inner">
          <p className="adm-savebar__status" role="status" data-testid="settings-status">
            {success ? <span className="adm-ok-text">{success}</span> : dirty ? 'You have unsaved changes.' : 'All changes saved.'}
          </p>
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} data-testid="settings-save">
            {busy ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const heading = usePageHeading('Settings');
  const loaded = useAdminData(() => api.admin.settings(), []);
  return (
    <section className="adm-page" aria-labelledby="adm-settings-title">
      <div className="adm-page__head">
        <h1 id="adm-settings-title" ref={heading} tabIndex={-1} className="adm-page__title">
          Settings
        </h1>
      </div>
      {loaded.data ? (
        <SettingsEditor initial={loaded.data} onSaved={loaded.setData} />
      ) : loaded.error !== undefined ? (
        <LoadError error={loaded.error} onRetry={loaded.reload} what="the settings" />
      ) : (
        <Loading>Loading the settings…</Loading>
      )}
    </section>
  );
}
