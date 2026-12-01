import type { Collage } from '../types/catalog';
import { FallbackImage } from './FallbackImage';

export interface CollageImageProps {
  collage: Collage;
  /** The `sizes` attribute for the responsive srcset. */
  sizes: string;
  priority?: boolean;
  className?: string;
  /** Pass "" when a caption or nearby text already describes the collage. */
  alt?: string;
}

/** An approved collage, responsive (480, 800 and full width files) with reserved space. */
export function CollageImage({ collage, sizes, priority = false, className, alt }: CollageImageProps) {
  const { src, srcSet, width, height } = collage.image;
  return (
    <FallbackImage
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      width={width}
      height={height}
      alt={alt ?? collage.alt}
      priority={priority}
      fallbackLabel={`${collage.title} collage`}
      className={['collage-image', className].filter(Boolean).join(' ')}
    />
  );
}
