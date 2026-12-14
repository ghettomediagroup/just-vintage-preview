/**
 * Client for the store API (the Cloudflare Worker in worker/). Same origin by default;
 * a static copy of the site (GitHub Pages) sets VITE_API_BASE to the Worker's address.
 * Contract: docs/COMMERCE-API.md.
 */
import type {
  AdminOrder,
  AdminSession,
  AdminOrderSummary,
  AdminStats,
  CheckoutRequest,
  CheckoutResponse,
  OrderStatus,
  PublicConfig,
  PublicOrder,
  StoreSettings,
} from '../types/commerce';
import { DEFAULT_PRICING } from './pricing';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
export const API_BASE = (env.VITE_API_BASE ?? '').replace(/\/$/, '');

/** True when admin calls can use cookies (the admin only works on the API's own origin). */
export const ADMIN_ON_THIS_ORIGIN = API_BASE === '' || (typeof window !== 'undefined' && API_BASE === window.location.origin);

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      ...init,
      credentials: path.startsWith('/api/admin') ? 'include' : 'omit',
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError('We could not reach the store right now. Check your connection and try again.', 0);
  }
  if (path.endsWith('.csv') && res.ok) return (await res.text()) as unknown as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* no JSON body */
  }
  if (!res.ok) {
    const msg = body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : `Request failed (${res.status}).`;
    throw new ApiError(msg, res.status);
  }
  return body as T;
}

/** Fallback when the API cannot be reached: prices still show, checkout says it is unavailable. */
export const OFFLINE_CONFIG: PublicConfig = {
  mode: 'demo',
  acceptingOrders: false,
  pricing: DEFAULT_PRICING,
  stripeReady: false,
  shipsTo: ['US'],
};

export const api = {
  config: () => request<PublicConfig>('/api/config'),
  checkout: (body: CheckoutRequest) => request<CheckoutResponse>('/api/checkout', { method: 'POST', body: JSON.stringify(body) }),
  /** Order page and confirmation (token from the order link). Confirms Stripe payment first if needed. */
  order: (id: string, token: string) =>
    request<PublicOrder>(`/api/orders/${encodeURIComponent(id)}?t=${encodeURIComponent(token)}`),
  /** "Track your order" with order number and email. Returns the order and its token. */
  lookup: (orderId: string, email: string) =>
    request<{ order: PublicOrder; token: string }>('/api/orders/lookup', { method: 'POST', body: JSON.stringify({ orderId, email }) }),

  admin: {
    session: () => request<AdminSession>('/api/admin/session'),
    login: (password: string) => request<AdminSession>('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) }),
    logout: () => request<{ signedIn: false }>('/api/admin/logout', { method: 'POST' }),
    stats: () => request<AdminStats>('/api/admin/stats'),
    orders: (params: { status?: OrderStatus | 'open' | 'all'; q?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.status) qs.set('status', params.status);
      if (params.q) qs.set('q', params.q);
      return request<{ orders: AdminOrderSummary[] }>(`/api/admin/orders${qs.size ? `?${qs}` : ''}`);
    },
    order: (id: string) => request<AdminOrder>(`/api/admin/orders/${encodeURIComponent(id)}`),
    updateOrder: (id: string, patch: { status?: OrderStatus; carrier?: string; trackingNumber?: string; trackingUrl?: string }) =>
      request<AdminOrder>(`/api/admin/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    addNote: (id: string, text: string) =>
      request<AdminOrder>(`/api/admin/orders/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify({ text }) }),
    exportCsv: () => request<string>('/api/admin/orders.csv'),
    settings: () => request<StoreSettings & { stripeConfigured: boolean; emailConfigured: boolean }>('/api/admin/settings'),
    saveSettings: (s: StoreSettings) => request<StoreSettings>('/api/admin/settings', { method: 'PUT', body: JSON.stringify(s) }),
  },
};
