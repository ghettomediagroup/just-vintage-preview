/**
 * Clipboard and Web Share helpers. Both report failure instead of throwing so
 * the caller can fall back to a selectable text area.
 */

/** Copies text with the async Clipboard API. Resolves false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export type ShareResult = 'shared' | 'cancelled' | 'unavailable' | 'failed';

/** Opens the system share sheet when the browser has one. */
export async function shareLink(data: { title: string; text: string; url: string }): Promise<ShareResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return 'unavailable';
  try {
    if (typeof navigator.canShare === 'function' && !navigator.canShare(data)) return 'unavailable';
    await navigator.share(data);
    return 'shared';
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}
