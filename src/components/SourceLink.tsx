import type { ReactNode } from 'react';
import { hostnameOf } from './catalogView';
import { ExternalIcon } from './Icons';

export interface SourceLinkProps {
  href: string;
  /** Visible link text. Defaults to the site's host name. */
  children?: ReactNode;
  /** Show the host name after the link text. */
  showHost?: boolean;
  className?: string;
}

/**
 * Longest last word kept on one line with the icon. A longer one (a host name such as
 * rediscovering-black-history.blogs.archives.gov is a single word) must stay free to wrap,
 * or it would run past the edge of a phone screen.
 */
const MAX_JOINED_WORD = 18;

/** Keeps the external-link icon on the same line as the last word of the text. */
function withTrailingIcon(text: ReactNode): ReactNode {
  const icon = <ExternalIcon className="source-link__icon" />;
  if (typeof text !== 'string') {
    return (
      <>
        {text}
        {icon}
      </>
    );
  }
  const trimmed = text.trimEnd();
  const split = trimmed.lastIndexOf(' ');
  const head = split >= 0 ? trimmed.slice(0, split + 1) : '';
  const last = split >= 0 ? trimmed.slice(split + 1) : trimmed;
  if (last.length > MAX_JOINED_WORD) {
    return (
      <>
        {trimmed}
        {icon}
      </>
    );
  }
  return (
    <>
      {head}
      <span className="source-link__tail">
        {last}
        {icon}
      </span>
    </>
  );
}

/** External source link. Opens in a new tab and says so to screen readers. */
export function SourceLink({ href, children, showHost = false, className }: SourceLinkProps) {
  const host = hostnameOf(href);
  const text = children ?? host;
  return (
    <a
      className={['source-link', className].filter(Boolean).join(' ')}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {showHost && children ? (
        <>
          <span className="source-link__text">{text}</span>
          <span className="source-link__host"> · {withTrailingIcon(host)}</span>
        </>
      ) : (
        <span className="source-link__text">{withTrailingIcon(text)}</span>
      )}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}
