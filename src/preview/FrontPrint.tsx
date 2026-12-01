/**
 * The front print: quote, optional slogan label, attribution and optional
 * portrait, laid out as live HTML over the garment drawing.
 *
 * With a portrait, the print area runs from below the collar to the hem. The
 * type block sits at its top and may use up to 40% of its height; the portrait
 * box takes the rest, so the two can never overlap. Inside that box the portrait
 * stands on the hem: it is sized and placed from the measured ink of its masks,
 * so its faded shoulders meet the bottom of the shirt like the approved mockups,
 * and any spare height falls between the attribution and the head. Without a
 * portrait, the type block is centered in the type-only area on the chest.
 */
import { useRef, type CSSProperties } from 'react';
import type { ResolvedDesign } from '../types/catalog';
import { DEFAULT_PLACEHOLDER, NULL_PROMPT, isSlogan } from './describe';
import { PRINT_AREA, TYPE_AREA } from './geometry';
import { combineExtents, usePortraitExtents } from './inkExtent';
import { sizeQuote } from './printType';
import { useFitText } from './useFitText';

/** Share of the print area height the type block may use when a portrait sits below it. */
export const TEXT_SHARE_WITH_PORTRAIT = 0.4;

interface FrontPrintProps {
  design: ResolvedDesign | null;
  inkHex: string;
  placeholderText?: string;
  variant: 'full' | 'thumb';
}

export function FrontPrint({ design, inkHex, placeholderText, variant }: FrontPrintProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const blockRef = useRef<HTMLDivElement>(null);

  const portrait = design?.person.portrait;
  const extents = usePortraitExtents(portrait);
  const quote = design?.quote;
  const slogan = design ? isSlogan(design) : false;
  // An empty placeholder counts as none. With no design at all, the customizer's
  // placeholder (for example "Choose a person to begin") replaces the default prompt.
  const placeholder = placeholderText?.trim() ? placeholderText : undefined;
  const nullPrompt = placeholder ?? NULL_PROMPT;
  const mainText = design ? (quote?.text ?? placeholder ?? DEFAULT_PLACEHOLDER) : nullPrompt;
  const sizes = sizeQuote(mainText, !portrait);
  // Placeholders and prompts are set smaller than a real quote.
  const quoteSize = quote ? sizes.quote : Math.min(sizes.quote, design ? 4.4 : 4.2);

  const layout = portrait ? 'portrait' : 'type';
  const area = portrait ? PRINT_AREA : TYPE_AREA;
  // The type block may use the whole type-only area, or the top share of the portrait layout.
  const ratio = portrait ? TEXT_SHARE_WITH_PORTRAIT : 1;
  const fitKey = [layout, mainText, quote?.label ?? '', design?.person.displayName ?? '', quoteSize, sizes.attribution].join('|');
  useFitText(blockRef, areaRef, ratio, fitKey, sizes.maxLines);

  const maskMode = design?.portraitInkMode === 'light-on-dark' ? 'light' : 'dark';
  const maskUrl = portrait ? `url("${portrait[maskMode]}")` : undefined;

  const blockStyle = {
    '--q': quoteSize,
    '--a': sizes.attribution,
  } as CSSProperties;

  // Both masks set the scale (the same on every garment); the mask on show sets how low it stands.
  const both = extents ? combineExtents(extents.light, extents.dark) : undefined;
  const portraitStyle = {
    backgroundColor: design?.portraitInk.hex,
    maskImage: maskUrl,
    WebkitMaskImage: maskUrl,
    ...(both && extents
      ? { '--ink-span': (both.bottom - both.top).toFixed(3), '--ink-end': extents[maskMode].bottom.toFixed(3) }
      : {}),
  } as CSSProperties;

  return (
    <div
      ref={areaRef}
      className={`jvp-print jvp-print--${layout}`}
      data-testid="print-area"
      data-layout={layout}
      style={{
        color: inkHex,
        left: `${area.left}%`,
        top: `${area.top}%`,
        width: `${area.width}%`,
        height: `${area.height}%`,
      }}
    >
      {/* The zone carries the screen-print wear (type only: the portrait is already halftone screened). */}
      <div className={`jvp-print__zone${variant === 'full' ? ' jvp-worn' : ''}`}>
        <div
          ref={blockRef}
          className="jvp-print__block"
          style={blockStyle}
          data-lines={sizes.lines}
          data-max-lines={sizes.maxLines}
        >
          {design ? (
            <>
              {quote ? (
                <p className="jvp-print__quote" data-testid="print-quote">
                  {quote.text}
                </p>
              ) : (
                <p className="jvp-print__quote jvp-print__quote--placeholder" data-testid="print-placeholder">
                  {placeholder ?? DEFAULT_PLACEHOLDER}
                </p>
              )}
              {slogan && (
                // A slogan is always printed with its label (never as a personal quote).
                <p className="jvp-print__label" data-testid="print-label">
                  {quote?.label ?? 'Organization slogan'}
                </p>
              )}
              <p className="jvp-print__attribution" data-testid="print-attribution">
                {slogan ? (
                  <>
                    Honoring founder <span className="jvp-print__name">{design.person.displayName}</span>
                  </>
                ) : (
                  design.person.displayName
                )}
              </p>
            </>
          ) : (
            <p className="jvp-print__quote jvp-print__quote--placeholder jvp-print__prompt" data-testid="print-placeholder">
              {nullPrompt}
            </p>
          )}
        </div>
      </div>
      {portrait && maskUrl && (
        <div className="jvp-print__portrait-box">
          <div
            className="jvp-print__portrait"
            data-testid="print-portrait"
            role="img"
            aria-label={portrait.alt}
            data-mask={maskMode}
            data-portrait-ink={design?.portraitInk.id}
            data-extent={extents ? 'ready' : 'pending'}
            style={portraitStyle}
          />
        </div>
      )}
    </div>
  );
}
