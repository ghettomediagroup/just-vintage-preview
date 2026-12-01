/**
 * The site can be served from the domain root (local dev, most hosts) or from a subfolder
 * (for example GitHub Pages at /just-vintage-not-forgotten/). Vite sets BASE_URL from the
 * `base` option, which comes from the VITE_BASE environment variable at build time.
 */
// import.meta.env exists only in Vite builds; the Worker and Node scripts get the root.
const RAW_BASE: string = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';

/** Base with a trailing slash, e.g. "/" or "/just-vintage-not-forgotten/". */
export const BASE_URL = RAW_BASE.endsWith('/') ? RAW_BASE : `${RAW_BASE}/`;

/** Router basename without a trailing slash, e.g. "/" or "/just-vintage-not-forgotten". */
export const ROUTER_BASENAME = BASE_URL === '/' ? '/' : BASE_URL.slice(0, -1);

/** Prefixes a root-absolute public asset path ("/mockups/x.webp") with the base. Other values pass through. */
export function assetUrl(path: string): string;
export function assetUrl(path: string | undefined): string | undefined;
export function assetUrl(path: string | undefined): string | undefined {
  if (!path || !path.startsWith('/') || path.startsWith('//') || BASE_URL === '/') return path;
  return BASE_URL + path.slice(1);
}

/** Prefixes every URL in a srcset string ("/a-480.webp 480w, /a-800.webp 800w"). */
export function assetSrcSet(srcSet: string): string {
  if (BASE_URL === '/') return srcSet;
  return srcSet
    .split(',')
    .map((part) => {
      const [url, ...descriptor] = part.trim().split(/\s+/);
      return [assetUrl(url ?? ''), ...descriptor].join(' ');
    })
    .join(', ');
}
