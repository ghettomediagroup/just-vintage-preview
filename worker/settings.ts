/**
 * Store settings (payment mode, open or paused, pricing), kept in D1 under key 'store'.
 * Validation of prices is shared with the admin UI through pricingError.
 */
import { sizes } from '../src/data/catalog';
import { DEFAULT_PRICING, pricingError } from '../src/lib/pricing';
import type { SizeId } from '../src/types/catalog';
import type { PaymentMode, PricingSettings, StoreSettings } from '../src/types/commerce';
import type { Env } from './env';
import { isRecord } from './http';

export const PAYMENT_MODES: readonly PaymentMode[] = ['demo', 'request', 'stripe'];

export const DEFAULT_SETTINGS: StoreSettings = { mode: 'demo', acceptingOrders: true, pricing: DEFAULT_PRICING };

const SIZE_IDS = sizes.map((s) => s.id);

function isMode(value: unknown): value is PaymentMode {
  return typeof value === 'string' && (PAYMENT_MODES as readonly string[]).includes(value);
}

/** Reads settings, falling back to the defaults for anything missing or unreadable. */
export async function loadSettings(env: Env): Promise<StoreSettings> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'store'").first<{ value: string }>();
  if (!row) return DEFAULT_SETTINGS;
  let stored: unknown;
  try {
    stored = JSON.parse(row.value);
  } catch {
    console.error('store settings are not valid JSON; using defaults');
    return DEFAULT_SETTINGS;
  }
  const parsed = parseSettings(stored);
  if ('error' in parsed) {
    console.error('stored settings are not valid; using defaults:', parsed.error);
    return DEFAULT_SETTINGS;
  }
  return parsed.settings;
}

export async function saveSettings(env: Env, settings: StoreSettings): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('store', ?1, ?2)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(JSON.stringify(settings), new Date().toISOString())
    .run();
}

/**
 * Validates a StoreSettings object (admin PUT) and returns a clean copy with only known fields.
 */
export function parseSettings(input: unknown): { settings: StoreSettings } | { error: string } {
  if (!isRecord(input)) return { error: 'Settings are missing.' };
  if (!isMode(input.mode)) return { error: 'Payment mode must be demo, request or stripe.' };
  if (typeof input.acceptingOrders !== 'boolean') return { error: 'Choose whether the store is taking orders.' };
  const p = input.pricing;
  if (!isRecord(p)) return { error: 'Pricing is missing.' };
  if (p.currency !== 'usd') return { error: 'Only US dollars are supported.' };
  const upcharges = isRecord(p.sizeUpchargeCents) ? p.sizeUpchargeCents : {};
  const sizeUpchargeCents = Object.fromEntries(SIZE_IDS.map((id) => [id, upcharges[id]])) as Record<SizeId, number>;
  const pricing: PricingSettings = {
    basePriceCents: p.basePriceCents as number,
    sizeUpchargeCents,
    shippingFlatCents: p.shippingFlatCents as number,
    freeShippingThresholdCents: (p.freeShippingThresholdCents ?? null) as number | null,
    taxBps: p.taxBps as number,
    productionTimeText: typeof p.productionTimeText === 'string' ? p.productionTimeText.trim() : (p.productionTimeText as string),
    currency: 'usd',
  };
  const err = pricingError(pricing);
  if (err) return { error: err };
  return { settings: { mode: input.mode, acceptingOrders: input.acceptingOrders, pricing } };
}

/** Stripe mode only charges cards when a key is configured; otherwise it behaves like request mode. */
export function effectiveMode(settings: StoreSettings, env: Env): PaymentMode {
  if (settings.mode === 'stripe') return env.STRIPE_SECRET_KEY ? 'stripe' : 'request';
  return settings.mode;
}
