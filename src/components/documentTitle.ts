/**
 * Document titles. Each route can declare `handle: { title }` (a string, or a
 * function of the route params). The root layout applies the deepest title
 * before paint; a page can still refine it afterwards with useDocumentTitle.
 */
import { useEffect } from 'react';
import type { Params, UIMatch } from 'react-router';

export const SITE_NAME = 'Just Vintage, Not Forgotten';

export type RouteTitle = string | ((params: Params<string>) => string);

export interface RouteHandle {
  title?: RouteTitle;
}

export function formatDocumentTitle(title: string | undefined): string {
  return title ? `${title} · ${SITE_NAME}` : SITE_NAME;
}

/** Title for the deepest matched route that declares one, or undefined when none does. */
export function titleFromMatches(matches: UIMatch[]): string | undefined {
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const match = matches[i]!;
    const handle = match.handle as RouteHandle | undefined;
    if (handle && handle.title !== undefined) {
      const title = typeof handle.title === 'function' ? handle.title(match.params) : handle.title;
      return formatDocumentTitle(title);
    }
  }
  return undefined;
}

/** Sets the document title from inside a page (runs after the route title). */
export function useDocumentTitle(title: string | undefined): void {
  useEffect(() => {
    document.title = formatDocumentTitle(title);
  }, [title]);
}
