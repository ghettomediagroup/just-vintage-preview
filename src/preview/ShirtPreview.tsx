/**
 * Layered shirt renderer: garment drawing (SVG), front print (HTML), Divine Nine
 * sleeve marks and the inside collar print. The props contract is fixed: other
 * parts of the site render this component directly.
 */
import { useId, type CSSProperties } from 'react';
import type { Garment, Ink, PreviewView, ResolvedDesign } from '../types/catalog';
import { getGarment } from '../data/catalog';
import { pickInk } from '../lib/ink';
import { CollarSvg } from './CollarSvg';
import { collarStyle } from './collarStyle';
import { FrontPrint } from './FrontPrint';
import { GarmentSvg, type Crop } from './GarmentSvg';
import {
  COLLAR_LINE_1,
  COLLAR_LINE_2,
  describeCollar,
  describeFront,
  describeSleeves,
} from './describe';
import { SHIRT_H, SHIRT_W, SLEEVE_CROP, SLEEVE_CROP_R, SLEEVE_MARK } from './geometry';
import './preview.css';

export interface ShirtPreviewProps {
  /** null renders an empty garment with a prompt. */
  design: ResolvedDesign | null;
  view: PreviewView;
  /** 'full' for the customizer and product pages, 'thumb' for cards and the saved list (front only, no captions). */
  variant?: 'full' | 'thumb';
  /** Text shown on the chest when no quote is selected yet. */
  placeholderText?: string;
  className?: string;
}

type Side = 'screen-left' | 'screen-right';

const FALLBACK_GARMENT: Garment = {
  id: 'sand',
  name: 'Sand',
  hex: '#D2BA9F',
  collections: ['black-history', 'divine-nine'],
  inkPreference: ['brick', 'ink-black'],
};

/** Garment and ink to draw: the design's own, or a blank Sand shirt for a null design. */
function shirtColors(design: ResolvedDesign | null): { garment: Garment; ink: Ink } {
  if (design) return { garment: design.garment, ink: design.ink };
  const garment = getGarment('sand') ?? FALLBACK_GARMENT;
  return { garment, ink: pickInk(garment).ink };
}

/** React ids contain characters that are awkward inside url(#...) references. */
function useSvgId(): string {
  return `jvp${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function cx(...names: Array<string | false | undefined>): string {
  return names.filter(Boolean).join(' ');
}

const pct = (value: number, of: number) => `${((value / of) * 100).toFixed(3)}%`;

interface SleeveMarkProps {
  side: Side;
  text: string;
  style: CSSProperties;
}

function SleeveMark({ side, text, style }: SleeveMarkProps) {
  return (
    <span
      className="jvp-mark"
      data-testid={side === 'screen-left' ? 'sleeve-wearer-right' : 'sleeve-wearer-left'}
      data-side={side}
      style={style}
    >
      {text}
    </span>
  );
}

/** Mark position on the whole shirt (front view). */
function frontMarkStyle(side: Side): CSSProperties {
  const x = side === 'screen-left' ? SLEEVE_MARK.x : SHIRT_W - SLEEVE_MARK.x;
  return {
    left: pct(x, SHIRT_W),
    top: pct(SLEEVE_MARK.y, SHIRT_H),
    '--rot': `${side === 'screen-left' ? SLEEVE_MARK.angle : -SLEEVE_MARK.angle}deg`,
    '--mark': SLEEVE_MARK.size,
  } as CSSProperties;
}

/** Mark position inside a sleeve close-up crop. */
function cropMarkStyle(side: Side, crop: Crop): CSSProperties {
  const x = side === 'screen-left' ? SLEEVE_MARK.x : SHIRT_W - SLEEVE_MARK.x;
  return {
    left: pct(x - crop.x, crop.w),
    top: pct(SLEEVE_MARK.y - crop.y, crop.h),
    '--rot': `${side === 'screen-left' ? SLEEVE_MARK.angle : -SLEEVE_MARK.angle}deg`,
    '--mark': +((SLEEVE_MARK.size * SHIRT_W) / crop.w).toFixed(3),
  } as CSSProperties;
}

interface ViewProps {
  design: ResolvedDesign | null;
  garment: Garment;
  ink: Ink;
  uid: string;
  variant: 'full' | 'thumb';
  placeholderText?: string;
}

function FrontShirt({ design, garment, ink, uid, variant, placeholderText }: ViewProps) {
  return (
    <div
      className={cx('jvp-shirt', `jvp-shirt--${variant}`)}
      role="img"
      aria-label={describeFront(design, placeholderText)}
      data-testid="shirt-front"
      data-garment={garment.id}
      data-ink={ink.id}
      data-ink-mode={design?.inkMode}
    >
      <GarmentSvg hex={garment.hex} uid={uid} detail={variant} className="jvp-shirt__svg" />
      <FrontPrint design={design} inkHex={ink.hex} placeholderText={placeholderText} variant={variant} />
      {design?.sleeves && (
        <div className="jvp-shirt__marks" style={{ color: ink.hex }}>
          <SleeveMark side="screen-left" text={design.sleeves.wearerRight} style={frontMarkStyle('screen-left')} />
          <SleeveMark side="screen-right" text={design.sleeves.wearerLeft} style={frontMarkStyle('screen-right')} />
        </div>
      )}
    </div>
  );
}

function SleeveFigure({ design, garment, ink, uid, side }: ViewProps & { side: Side }) {
  const crop = side === 'screen-left' ? SLEEVE_CROP : SLEEVE_CROP_R;
  const wearerRight = side === 'screen-left';
  const label = wearerRight ? "Wearer's right sleeve" : "Wearer's left sleeve";
  const mark = design?.sleeves ? (wearerRight ? design.sleeves.wearerRight : design.sleeves.wearerLeft) : undefined;
  const detail = mark ? (wearerRight ? 'Founding year' : 'Greek letters') : 'Plain';
  return (
    <figure className="jvp-sleeve" data-side={side}>
      <div
        className="jvp-sleeve__crop"
        role="img"
        aria-label={mark ? `${label}, printed with ${mark}` : `${label}, plain`}
        style={{ aspectRatio: `${crop.w} / ${crop.h}` }}
      >
        <GarmentSvg hex={garment.hex} uid={`${uid}-${wearerRight ? 'r' : 'l'}`} detail="full" crop={crop} className="jvp-sleeve__svg" />
        {mark && (
          <div className="jvp-shirt__marks" style={{ color: ink.hex }}>
            <SleeveMark side={side} text={mark} style={cropMarkStyle(side, crop)} />
          </div>
        )}
      </div>
      <figcaption className="jvp-sleeve__caption">
        <span className="jvp-sleeve__label">{label}</span>
        <span className="jvp-sleeve__detail">{detail}</span>
      </figcaption>
    </figure>
  );
}

function SleevesView(props: ViewProps) {
  const { design } = props;
  return (
    <div className="jvp-sleeves" aria-label={describeSleeves(design)} role="group">
      <div className="jvp-sleeves__pair">
        <SleeveFigure {...props} side="screen-left" />
        <SleeveFigure {...props} side="screen-right" />
      </div>
      <p className="jvp-caption">Shown facing the shirt.</p>
      {design && !design.sleeves && <p className="jvp-note">Black History designs have plain sleeves.</p>}
      {!design && <p className="jvp-note">Choose a person to see the sleeve details.</p>}
    </div>
  );
}

function CollarView({ design, garment, ink, uid, variant }: ViewProps) {
  const size = design?.size;
  // Lettering follows the design's approved collage; only the Omega collar prints rules beside the size.
  const style = collarStyle(design);
  const rules = style === 'omega';
  return (
    <div className="jvp-collar-view">
      <div className="jvp-collar" role="img" aria-label={describeCollar(design)} data-garment={garment.id}>
        <CollarSvg hex={garment.hex} uid={uid} className="jvp-collar__svg" />
        <div className={`jvp-collar__print jvp-collar__print--${style}`} style={{ color: ink.hex }} data-collar-style={style}>
          <span className="jvp-collar__line1" data-testid="collar-line-1">
            {COLLAR_LINE_1}
          </span>
          <span className="jvp-collar__line2" data-testid="collar-line-2">
            {COLLAR_LINE_2}
          </span>
          <span className="jvp-collar__size-row">
            {rules && <span className="jvp-collar__rule" aria-hidden="true" />}
            <span
              className={cx('jvp-collar__size', !size && 'jvp-collar__size--placeholder')}
              data-testid="collar-size"
              data-placeholder={size ? undefined : 'true'}
            >
              {size ?? 'Size'}
            </span>
            {rules && <span className="jvp-collar__rule" aria-hidden="true" />}
          </span>
        </div>
      </div>
      {variant === 'full' && <p className="jvp-caption">Printed inside the back collar, above the size.</p>}
    </div>
  );
}

export function ShirtPreview({ design, view, variant = 'full', placeholderText, className }: ShirtPreviewProps) {
  const uid = useSvgId();
  const { garment, ink } = shirtColors(design);
  // Thumbnails always show the front.
  const activeView: PreviewView = variant === 'thumb' ? 'front' : view;
  const props: ViewProps = { design, garment, ink, uid, variant, placeholderText };

  return (
    <div
      className={cx('jvp', `jvp--${variant}`, `jvp--${activeView}`, className)}
      data-testid={`shirt-preview-${activeView}`}
      data-variant={variant}
    >
      {activeView === 'front' && <FrontShirt {...props} />}
      {activeView === 'sleeves' && <SleevesView {...props} />}
      {activeView === 'collar' && <CollarView {...props} />}
    </div>
  );
}
