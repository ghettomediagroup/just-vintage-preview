import './Wordmark.css';

export interface WordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  /** Optional third line, the way the collar print carries the size below the mark. */
  sizeLine?: string;
  className?: string;
}

/**
 * The brand mark as printed inside the back collar: JUST VINTAGE over
 * NOT FORGOTTEN in bold serif capitals. Purely visual; give the surrounding
 * link or heading its own accessible text.
 */
export function Wordmark({ size = 'md', sizeLine, className }: WordmarkProps) {
  return (
    <span className={['wordmark', `wordmark--${size}`, className].filter(Boolean).join(' ')} aria-hidden="true">
      <span className="wordmark__line wordmark__line--top">Just Vintage</span>
      <span className="wordmark__line wordmark__line--bottom">Not Forgotten</span>
      {sizeLine ? <span className="wordmark__size">{sizeLine}</span> : null}
    </span>
  );
}
