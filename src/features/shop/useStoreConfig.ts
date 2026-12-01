/**
 * Store settings (payment mode, open or paused, prices) from GET /api/config, loaded once per
 * visit and shared by every part of the site that shows a price or a checkout mode.
 *
 * The last good answer is kept in sessionStorage, so moving between pages or reloading in the
 * same tab does not ask again. When the API cannot be reached (a static copy of the site, or the
 * network is down), OFFLINE_CONFIG is used: prices still show, and checkout says ordering is not
 * available here.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { api, OFFLINE_CONFIG } from '../../lib/api';
import type { PaymentMode, PricingSettings, PublicConfig } from '../../types/commerce';

export type StoreConfigStatus = 'loading' | 'ready' | 'offline';

export interface StoreConfigState {
  config: PublicConfig;
  status: StoreConfigStatus;
}

const SESSION_KEY = 'jvnf.v1.storeConfig';
/** A cached answer older than this is refreshed when the cart opens. */
const FRESH_MS = 60_000;

const MODES: PaymentMode[] = ['demo', 'request', 'stripe'];

function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10_000_000;
}

/** Checks the shape of a config answer. A static host can answer /api/config with a web page. */
export function isPublicConfig(value: unknown): value is PublicConfig {
  if (!value || typeof value !== 'object') return false;
  const c = value as Partial<PublicConfig>;
  const p = c.pricing as Partial<PricingSettings> | undefined;
  return (
    MODES.includes(c.mode as PaymentMode) &&
    typeof c.acceptingOrders === 'boolean' &&
    !!p &&
    typeof p === 'object' &&
    isCents(p.basePriceCents) &&
    !!p.sizeUpchargeCents &&
    typeof p.sizeUpchargeCents === 'object' &&
    Object.values(p.sizeUpchargeCents).every(isCents) &&
    isCents(p.shippingFlatCents) &&
    (p.freeShippingThresholdCents === null || isCents(p.freeShippingThresholdCents)) &&
    isCents(p.taxBps) &&
    typeof p.productionTimeText === 'string'
  );
}

function normalize(config: PublicConfig): PublicConfig {
  return {
    ...config,
    stripeReady: config.stripeReady === true,
    shipsTo: ['US'],
    pricing: { ...OFFLINE_CONFIG.pricing, ...config.pricing, currency: 'usd' },
  };
}

interface Snapshot extends StoreConfigState {
  loadedAt: number;
}

let snapshot: Snapshot | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const LOADING: Snapshot = { config: OFFLINE_CONFIG, status: 'loading', loadedAt: 0 };

function emit(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function readSession(): Snapshot | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { config?: unknown; at?: unknown };
    if (!isPublicConfig(parsed.config) || typeof parsed.at !== 'number') return null;
    return { config: normalize(parsed.config), status: 'ready', loadedAt: parsed.at };
  } catch {
    return null;
  }
}

function writeSession(config: PublicConfig, at: number) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ config, at }));
  } catch {
    /* storage blocked: the answer still lasts for this page */
  }
}

function load(): Promise<void> {
  if (inflight) return inflight;
  inflight = api
    .config()
    .then((answer: unknown) => {
      if (!isPublicConfig(answer)) throw new Error('Not a store config');
      const config = normalize(answer);
      const at = Date.now();
      writeSession(config, at);
      emit({ config, status: 'ready', loadedAt: at });
    })
    .catch(() => {
      // Keep a good answer from earlier in this visit; otherwise fall back to the offline config.
      if (snapshot?.status === 'ready') return;
      emit({ config: OFFLINE_CONFIG, status: 'offline', loadedAt: Date.now() });
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function ensureLoaded() {
  if (snapshot) return;
  const cached = readSession();
  if (cached) {
    snapshot = cached;
    return;
  }
  snapshot = LOADING;
  void load();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  ensureLoaded();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Snapshot {
  return snapshot ?? LOADING;
}

/**
 * Asks the API again: after "Try again", or when the cart opens with an answer older than a minute
 * (so the shopper sees the current payment mode before checking out).
 */
export function refreshStoreConfig(options: { ifOlderThan?: number } = {}): Promise<void> {
  const current = snapshot;
  if (current && current.status !== 'loading' && options.ifOlderThan !== undefined) {
    if (current.status === 'ready' && Date.now() - current.loadedAt < options.ifOlderThan) return Promise.resolve();
  }
  if (current?.status === 'offline') emit({ ...current, status: 'loading' });
  return load();
}

export interface UseStoreConfig extends StoreConfigState {
  /** True until the first answer (or failure) arrives in this visit. */
  loading: boolean;
  /** True when the API could not be reached and OFFLINE_CONFIG is in use. */
  offline: boolean;
  /** The mode checkout actually uses: stripe without a configured key behaves like request. */
  effectiveMode: PaymentMode;
  /** True when the shopper can place an order right now. */
  canCheckout: boolean;
  pricing: PricingSettings;
  reload: () => Promise<void>;
  /** Refreshes when the cached answer is older than a minute. */
  revalidate: () => Promise<void>;
}

export function effectiveModeOf(config: PublicConfig): PaymentMode {
  return config.mode === 'stripe' && !config.stripeReady ? 'request' : config.mode;
}

export function useStoreConfig(): UseStoreConfig {
  const state = useSyncExternalStore(subscribe, getSnapshot, () => LOADING);
  const reload = useCallback(() => refreshStoreConfig(), []);
  const revalidate = useCallback(() => refreshStoreConfig({ ifOlderThan: FRESH_MS }), []);
  return {
    config: state.config,
    status: state.status,
    loading: state.status === 'loading',
    offline: state.status === 'offline',
    effectiveMode: effectiveModeOf(state.config),
    canCheckout: state.status === 'ready' && state.config.acceptingOrders,
    pricing: state.config.pricing,
    reload,
    revalidate,
  };
}

/** Test helper: forget the cached answer. */
export function __resetStoreConfigForTests(): void {
  snapshot = null;
  inflight = null;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}
