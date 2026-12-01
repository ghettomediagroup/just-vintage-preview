import { Fragment, type ReactNode } from 'react';
import { SourceLink } from './SourceLink';

/** Web addresses inside catalog prose, such as "Archived copy: https://web.archive.org/...". */
const URL_PATTERN = /https?:\/\/[^\s<>"“”‘’]+/g;

/** Sentence punctuation that may follow an address but is not part of it. */
const TRAILING_PUNCTUATION = /[.,;:!?'’"”]$/;

export type TextPart = { kind: 'text'; text: string } | { kind: 'url'; href: string };

/** Drops sentence punctuation (and an unmatched closing bracket) from the end of an address. */
function trimAddress(candidate: string): string {
  let url = candidate;
  for (;;) {
    if (TRAILING_PUNCTUATION.test(url)) {
      url = url.slice(0, -1);
      continue;
    }
    if (url.endsWith(')') && (url.match(/\(/g) ?? []).length < (url.match(/\)/g) ?? []).length) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

/** Splits prose into plain text and web addresses, keeping every character in order. */
export function splitUrls(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const href = trimAddress(match[0]);
    if (!/^https?:\/\/[^/]+\.[^/]+/.test(href)) continue;
    if (start > last) parts.push({ kind: 'text', text: text.slice(last, start) });
    parts.push({ kind: 'url', href });
    last = start + href.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/**
 * Prose with any web addresses turned into source links that show the site's
 * name. A long raw address cannot widen the page, and screen readers announce
 * a named link instead of reading the address character by character.
 */
export function LinkifiedText({ text }: { text: string }): ReactNode {
  return splitUrls(text).map((part, index) =>
    part.kind === 'text' ? <Fragment key={index}>{part.text}</Fragment> : <SourceLink key={index} href={part.href} />,
  );
}
