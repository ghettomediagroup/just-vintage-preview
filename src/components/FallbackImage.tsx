import { useState, type CSSProperties } from 'react';
import './FallbackImage.css';

export interface FallbackImageProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  srcSet?: string;
  sizes?: string;
  /** Above-the-fold images load eagerly with high priority; everything else lazy-loads. */
  priority?: boolean;
  /** Short text shown in the placeholder if the file cannot be loaded. */
  fallbackLabel?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * An image with intrinsic width and height (so the layout never shifts) that
 * degrades to a quiet labeled placeholder of the same shape if the file is
 * missing, instead of a broken-image icon.
 */
export function FallbackImage({
  src,
  alt,
  width,
  height,
  srcSet,
  sizes,
  priority = false,
  fallbackLabel,
  className,
  style,
}: FallbackImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const classes = ['fallback-image', className].filter(Boolean).join(' ');

  if (failedSrc === src) {
    return (
      <span
        className={`${classes} fallback-image--missing`}
        style={{ ...style, aspectRatio: `${width} / ${height}` }}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
      >
        {fallbackLabel ? <span className="fallback-image__label">{fallbackLabel}</span> : null}
      </span>
    );
  }

  return (
    <img
      className={classes}
      style={style}
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      width={width}
      height={height}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      onError={() => setFailedSrc(src)}
    />
  );
}
