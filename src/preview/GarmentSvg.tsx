/**
 * The front flat-lay tee: silhouette in the garment color, washed-cotton texture,
 * soft folds, seams, stitching, ribbed crew neck and a soft drop shadow.
 *
 * All shading is black or white at low opacity, so the same drawing works for
 * every garment color. The texture filter is rendered once per shirt, and is
 * skipped for thumbnails to keep lists cheap.
 */
import { memo } from 'react';
import { garmentTone } from './color';
import { WashFilter } from './WashFilter';
import {
  ARMHOLE_CTRL_L,
  ARMPIT_CTRL_L,
  ARMPIT_L,
  COLLAR,
  COLLAR_L,
  CUFF_INNER_L,
  HEM_L,
  NECK_OPENING,
  SHIRT_H,
  SHIRT_PATH,
  SHIRT_W,
  SHOULDER_L,
  SIDE_CTRL_L,
  SLEEVE_TIP_L,
  SLEEVE_TOP_CTRL_L,
  UNDERARM_L,
  cuffLineL,
  mirrorPoint,
  ovalBetween,
  ovalBottom,
  ovalPath,
  ovalTop,
} from './geometry';

export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GarmentSvgProps {
  hex: string;
  /** Unique, CSS-safe prefix for SVG definitions. */
  uid: string;
  detail: 'full' | 'thumb';
  /** Zoomed crop of the same drawing (sleeve close-ups). */
  crop?: Crop;
  className?: string;
}

type Pt = readonly [number, number];
const pt = ([x, y]: Pt) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const line = (a: Pt, b: Pt) => `M ${pt(a)} L ${pt(b)}`;
const mirrorLine = ([a, b]: [Pt, Pt]): [Pt, Pt] => [mirrorPoint(a), mirrorPoint(b)];

/* Static detail paths, computed once. */
const CUFF_BAND_L = (() => {
  const [a, b] = cuffLineL(31);
  return `M ${pt(SLEEVE_TIP_L)} L ${pt(CUFF_INNER_L)} L ${pt(b)} L ${pt(a)} Z`;
})();
const CUFF_BAND_R = (() => {
  const [a, b] = mirrorLine(cuffLineL(31));
  return `M ${pt(mirrorPoint(SLEEVE_TIP_L))} L ${pt(mirrorPoint(CUFF_INNER_L))} L ${pt(b)} L ${pt(a)} Z`;
})();
const CUFF_FOLD = [cuffLineL(31), mirrorLine(cuffLineL(31))].map(([a, b]) => line(a, b)).join(' ');
const CUFF_STITCH = [cuffLineL(15), cuffLineL(21), mirrorLine(cuffLineL(15)), mirrorLine(cuffLineL(21))]
  .map(([a, b]) => line(a, b))
  .join(' ');
const CUFF_EDGE = [line(SLEEVE_TIP_L, CUFF_INNER_L), line(mirrorPoint(SLEEVE_TIP_L), mirrorPoint(CUFF_INNER_L))].join(' ');

/* Sleeve areas, bounded by the armhole seam, so sleeve shading never spills onto the body. */
const sleeveArea = (m: (q: Pt) => Pt) =>
  `M ${pt(m(SHOULDER_L))} Q ${pt(m(SLEEVE_TOP_CTRL_L))} ${pt(m(SLEEVE_TIP_L))} L ${pt(m(CUFF_INNER_L))} ` +
  `L ${pt(m(UNDERARM_L))} Q ${pt(m(ARMPIT_CTRL_L))} ${pt(m(ARMPIT_L))} Q ${pt(m(ARMHOLE_CTRL_L))} ${pt(m(SHOULDER_L))} Z`;
const same = (q: Pt) => q;
const SLEEVE_AREA_L = sleeveArea(same);
const SLEEVE_AREA_R = sleeveArea(mirrorPoint);

const HEM_Y = HEM_L[1];
const hemCurve = (dy: number) => `M 160 ${HEM_Y - dy} Q 500 ${HEM_Y + 9 - dy} 840 ${HEM_Y - dy}`;

const SHOULDER_SEAMS = [same, mirrorPoint].map((m) => `M ${pt(m(COLLAR_L))} L ${pt(m(SHOULDER_L))}`).join(' ');
const ARMHOLE_SEAMS = [same, mirrorPoint]
  .map((m) => `M ${pt(m(SHOULDER_L))} Q ${pt(m(ARMHOLE_CTRL_L))} ${pt(m(ARMPIT_L))}`)
  .join(' ');
const SIDE_EDGES = [same, mirrorPoint]
  .map((m) => `M ${pt(m(ARMPIT_L))} C ${pt(m(SIDE_CTRL_L[0]))} ${pt(m(SIDE_CTRL_L[1]))} ${pt(m(HEM_L))}`)
  .join(' ');

/* The rib band: between the collar's outer edge and the neck opening. */
const RING = `${ovalPath(COLLAR)} ${ovalPath(NECK_OPENING)}`;
const RIB_MIDDLE = ovalBetween(COLLAR, NECK_OPENING);

/** Soft folds: [cx, cy, rx, ry, rotation, kind]. Mirrored for the right half. */
type Fold = [number, number, number, number, number, 'dark' | 'light'];
const FOLDS_LEFT: Fold[] = [
  [236, 450, 96, 10, 58, 'dark'],
  [251, 442, 84, 6, 58, 'light'],
  [214, 570, 80, 8, 76, 'dark'],
  [112, 238, 60, 8, 140, 'dark'],
  [125, 228, 48, 5, 140, 'light'],
  [455, 116, 70, 12, 8, 'dark'],
];
const FOLDS_BODY: Fold[] = [
  [338, 712, 150, 11, 5, 'dark'],
  [338, 698, 140, 7, 5, 'light'],
  [668, 762, 160, 10, -4, 'dark'],
  [668, 749, 150, 6, -4, 'light'],
  [560, 560, 120, 9, -12, 'dark'],
];

function GarmentSvgImpl({ hex, uid, detail, crop, className }: GarmentSvgProps) {
  const tone = garmentTone(hex);
  const id = (name: string) => `${uid}-${name}`;
  const ref = (name: string) => `url(#${id(name)})`;
  const zoom = crop ? SHIRT_W / crop.w : 1;
  const viewBox = crop ? `${crop.x} ${crop.y} ${crop.w} ${crop.h}` : `0 0 ${SHIRT_W} ${SHIRT_H}`;
  const full = detail === 'full';
  const sh = (a: number) => +(a * tone.shadow).toFixed(3);
  const hi = (a: number) => +(a * tone.highlight).toFixed(3);

  const folds = [...FOLDS_LEFT, ...FOLDS_LEFT.map(([x, y, rx, ry, r, k]): Fold => [SHIRT_W - x, y, rx, ry, -r, k]), ...FOLDS_BODY];

  return (
    <svg
      className={className}
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
      overflow={crop ? 'hidden' : 'visible'}
    >
      <defs>
        <path id={id('shape')} d={SHIRT_PATH} />
        <clipPath id={id('clip')}>
          <use href={`#${id('shape')}`} />
        </clipPath>
        <clipPath id={id('ring')}>
          <path d={RING} clipRule="evenodd" />
        </clipPath>
        <filter id={id('shadow')} x="-8%" y="-8%" width="116%" height="124%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation={full ? 10 : 7} />
        </filter>
        {full && <WashFilter id={id('wash')} width={SHIRT_W} height={SHIRT_H} tone={tone} zoom={zoom} />}
        <linearGradient id={id('light')} x1="0" y1="0" x2="0" y2={SHIRT_H} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity={hi(0.07)} />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.7" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={sh(0.1)} />
        </linearGradient>
        <linearGradient id={id('sides')} x1="170" y1="0" x2="830" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity={sh(0.1)} />
          <stop offset="0.08" stopColor="#000" stopOpacity="0" />
          <stop offset="0.92" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={sh(0.1)} />
        </linearGradient>
        <radialGradient id={id('chest')} cx="500" cy="330" r="390" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity={hi(0.06)} />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('sleeveL')} x1="182" y1="206" x2="86" y2="316" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity={sh(0.16)} />
          <stop offset="0.38" stopColor="#000" stopOpacity="0" />
          <stop offset="0.75" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity={hi(0.07)} />
        </linearGradient>
        <linearGradient
          id={id('sleeveR')}
          x1={SHIRT_W - 182}
          y1="206"
          x2={SHIRT_W - 86}
          y2="316"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#000" stopOpacity={sh(0.16)} />
          <stop offset="0.38" stopColor="#000" stopOpacity="0" />
          <stop offset="0.75" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity={hi(0.07)} />
        </linearGradient>
        <radialGradient id={id('foldDark')}>
          <stop offset="0" stopColor="#000" stopOpacity={sh(0.13)} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('foldLight')}>
          <stop offset="0" stopColor="#fff" stopOpacity={hi(0.09)} />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('neckIn')} x1="0" y1={NECK_OPENING.cy - NECK_OPENING.top} x2="0" y2={NECK_OPENING.cy + NECK_OPENING.bottom} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity={tone.light ? 0.26 : 0.36} />
          <stop offset="1" stopColor="#000" stopOpacity={tone.light ? 0.1 : 0.16} />
        </linearGradient>
        <linearGradient id={id('ringShade')} x1="0" y1={COLLAR.cy - COLLAR.top} x2="0" y2={COLLAR.cy + COLLAR.bottom} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity={sh(0.1)} />
          <stop offset="0.5" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity={hi(0.08)} />
        </linearGradient>
      </defs>

      {/* Soft drop shadow on the table. */}
      <use
        href={`#${id('shape')}`}
        transform="translate(4 12)"
        fill="#2a1c12"
        fillOpacity={tone.light ? 0.3 : 0.36}
        filter={ref('shadow')}
      />

      {/* The garment itself. */}
      <use href={`#${id('shape')}`} className="jvp-garment-fill" style={{ fill: hex }} />

      <g clipPath={ref('clip')}>
        {full && <rect x="0" y="0" width={SHIRT_W} height={SHIRT_H} filter={ref('wash')} />}

        {/* Light falloff, side shading, chest and sleeve shading. */}
        <rect x="0" y="0" width={SHIRT_W} height={SHIRT_H} fill={ref('light')} />
        <rect x="0" y="340" width={SHIRT_W} height={SHIRT_H - 340} fill={ref('sides')} />
        <rect x="0" y="0" width={SHIRT_W} height={SHIRT_H} fill={ref('chest')} />
        <path d={SLEEVE_AREA_L} fill={ref('sleeveL')} />
        <path d={SLEEVE_AREA_R} fill={ref('sleeveR')} />

        {/* Folds. */}
        {folds.map(([cx, cy, rx, ry, r, kind], i) => (
          <ellipse
            key={i}
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            transform={`rotate(${r} ${cx} ${cy})`}
            fill={ref(kind === 'dark' ? 'foldDark' : 'foldLight')}
          />
        ))}

        {/* Seams: shoulders, armholes, faded fold edges. */}
        <path d={SIDE_EDGES} fill="none" stroke="#fff" strokeOpacity={hi(0.07)} strokeWidth="7" />
        <path d={SHOULDER_SEAMS} fill="none" stroke="#000" strokeOpacity={sh(0.14)} strokeWidth="1.8" />
        <path d={SHOULDER_SEAMS} fill="none" stroke="#fff" strokeOpacity={hi(0.09)} strokeWidth="1.2" transform="translate(0 2.4)" />
        <path d={ARMHOLE_SEAMS} fill="none" stroke="#000" strokeOpacity={sh(0.18)} strokeWidth="2" />
        <path d={ARMHOLE_SEAMS} fill="none" stroke="#fff" strokeOpacity={hi(0.08)} strokeWidth="1.4" transform="translate(2.6 0)" />

        {/* Sleeve hems: folded band, double-needle stitching, faded edge. */}
        <path d={`${CUFF_BAND_L} ${CUFF_BAND_R}`} fill="#fff" fillOpacity={hi(0.05)} />
        <path d={CUFF_FOLD} fill="none" stroke="#000" strokeOpacity={sh(0.13)} strokeWidth="1.6" />
        <path d={CUFF_FOLD} fill="none" stroke="#fff" strokeOpacity={hi(0.07)} strokeWidth="1.2" transform="translate(1.2 -1.2)" />
        {full && (
          <path d={CUFF_STITCH} fill="none" stroke="#000" strokeOpacity={sh(0.26)} strokeWidth="1.4" strokeDasharray="5 3.4" />
        )}
        <path d={CUFF_EDGE} fill="none" stroke="#fff" strokeOpacity={hi(0.14)} strokeWidth="4" />

        {/* Bottom hem. */}
        <path d={`${hemCurve(32)} L 840 ${HEM_Y + 20} L 160 ${HEM_Y + 20} Z`} fill="#fff" fillOpacity={hi(0.045)} />
        <path d={hemCurve(32)} fill="none" stroke="#000" strokeOpacity={sh(0.12)} strokeWidth="1.6" />
        <path d={hemCurve(32)} fill="none" stroke="#fff" strokeOpacity={hi(0.07)} strokeWidth="1.2" transform="translate(0 -1.6)" />
        {full && (
          <path
            d={`${hemCurve(21)} ${hemCurve(14)}`}
            fill="none"
            stroke="#000"
            strokeOpacity={sh(0.26)}
            strokeWidth="1.4"
            strokeDasharray="5 3.4"
          />
        )}
        <path d={hemCurve(0)} fill="none" stroke="#fff" strokeOpacity={hi(0.15)} strokeWidth="4" />

        {/* Crew neck: inside back through the opening, then the rib band. */}
        <path d={ovalPath(NECK_OPENING)} fill={ref('neckIn')} />
        <path d={RING} fillRule="evenodd" fill={hex} className="jvp-garment-fill" style={{ fill: hex }} />
        <path d={RING} fillRule="evenodd" fill="#fff" fillOpacity={hi(0.035)} />
        <path d={RING} fillRule="evenodd" fill={ref('ringShade')} />
        {full && (
          <g clipPath={ref('ring')}>
            <path
              d={ovalPath(RIB_MIDDLE)}
              fill="none"
              stroke="#000"
              strokeOpacity={sh(0.2)}
              strokeWidth="26"
              strokeDasharray="1.5 2.6"
            />
          </g>
        )}
        {/* Front neckline seam and coverstitch below the rib. */}
        <path
          d={ovalBottom(COLLAR)}
          fill="none"
          stroke="#000"
          strokeOpacity={sh(0.24)}
          strokeWidth="1.8"
        />
        {full && (
          <path
            d={ovalBottom(COLLAR, 7)}
            fill="none"
            stroke="#000"
            strokeOpacity={sh(0.22)}
            strokeWidth="1.3"
            strokeDasharray="4.5 3"
          />
        )}
        {/* Rolled edge of the front rib catches the light; back rib edge falls into shadow. */}
        <path
          d={ovalBottom(NECK_OPENING)}
          fill="none"
          stroke="#fff"
          strokeOpacity={hi(0.22)}
          strokeWidth="2.2"
        />
        <path
          d={ovalTop(NECK_OPENING)}
          fill="none"
          stroke="#000"
          strokeOpacity={sh(0.28)}
          strokeWidth="1.6"
        />
        <path
          d={ovalTop(COLLAR)}
          fill="none"
          stroke="#fff"
          strokeOpacity={hi(0.12)}
          strokeWidth="2"
        />
      </g>
    </svg>
  );
}

export const GarmentSvg = memo(GarmentSvgImpl);
