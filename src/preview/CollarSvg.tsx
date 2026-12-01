/**
 * Looking into the back neck of the tee, like the collar close-ups on the
 * approved collages: shoulder fabric outside, the ribbed collar band as a wide U
 * (nearly flat across the back neck, straight down the sides), the back neck
 * tape with its stitching, and the inner back panel where the brand mark prints.
 *
 * Every curve is the same U-shaped center line offset inward or outward, so the
 * rib, its ribbing, the tape and the stitch lines always stay parallel.
 */
import { memo } from 'react';
import { garmentTone } from './color';
import { COLLAR_VIEW_H, COLLAR_VIEW_W } from './geometry';
import { WashFilter } from './WashFilter';

interface CollarSvgProps {
  hex: string;
  uid: string;
  className?: string;
}

const W = COLLAR_VIEW_W;
const H = COLLAR_VIEW_H;
const RIB = 80;
const HALF = RIB / 2;
const TAPE = 46;
const BOTTOM = H + 40;

/**
 * The collar center line, offset by `inset` (positive moves inward, toward the
 * print; negative moves outward, toward the shoulders).
 */
export function collarPath(inset: number): string {
  // Sides flare slightly outward toward the bottom, like a neckline seen from above.
  const left = 140 + inset;
  const right = W - 140 - inset;
  const leftFoot = 104 + inset;
  const rightFoot = W - 104 - inset;
  const top = 116 + inset;
  const bend = 420;
  const k = 0.72;
  return [
    `M ${leftFoot} ${BOTTOM}`,
    `L ${left} ${bend}`,
    `C ${left + 6} ${bend - (bend - top) * k} ${500 - (500 - left) * k} ${top} 500 ${top}`,
    `C ${500 + (right - 500) * k} ${top} ${right - 6} ${bend - (bend - top) * k} ${right} ${bend}`,
    `L ${rightFoot} ${BOTTOM}`,
  ].join(' ');
}

const INNER_AREA = `${collarPath(HALF)} Z`;

function CollarSvgImpl({ hex, uid, className }: CollarSvgProps) {
  const tone = garmentTone(hex);
  const id = (name: string) => `${uid}-${name}`;
  const ref = (name: string) => `url(#${id(name)})`;
  const sh = (a: number) => +(a * tone.shadow).toFixed(3);
  const hi = (a: number) => +(a * tone.highlight).toFixed(3);

  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={id('inner')}>
          <path d={INNER_AREA} />
        </clipPath>
        <WashFilter id={id('wash')} width={W} height={H} tone={tone} grain={0.42} mottle={0.03} seed={11} />
        <radialGradient id={id('outside')} cx="500" cy="60" r="760" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity={hi(0.07)} />
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={sh(0.24)} />
        </radialGradient>
        <linearGradient id={id('depth')} x1="0" y1={116 + HALF} x2="0" y2={H} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity={tone.light ? 0.26 : 0.38} />
          <stop offset="0.28" stopColor="#000" stopOpacity={tone.light ? 0.1 : 0.16} />
          <stop offset="1" stopColor="#000" stopOpacity={tone.light ? 0.06 : 0.1} />
        </linearGradient>
        <linearGradient id={id('ribShade')} x1="0" y1="70" x2="0" y2={H} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#000" stopOpacity={sh(0.14)} />
          <stop offset="0.5" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity={hi(0.06)} />
        </linearGradient>
      </defs>

      {/* Shoulder fabric outside the collar. */}
      <rect width={W} height={H} className="jvp-garment-fill" style={{ fill: hex }} />
      <rect width={W} height={H} filter={ref('wash')} />
      <rect width={W} height={H} fill={ref('outside')} />

      {/* Inner back panel, in the shadow of the collar. */}
      <path d={INNER_AREA} fill="#000" fillOpacity={tone.light ? 0.05 : 0.08} />
      <path d={INNER_AREA} fill={ref('depth')} />

      {/* Back neck tape just inside the rib, with two rows of stitching. */}
      <g clipPath={ref('inner')}>
        <path d={collarPath(HALF + TAPE / 2)} fill="none" stroke="#000" strokeOpacity={sh(0.09)} strokeWidth={TAPE} />
        <path d={collarPath(HALF + TAPE)} fill="none" stroke="#000" strokeOpacity={sh(0.22)} strokeWidth="2" />
        <path
          d={collarPath(HALF + TAPE + 2.5)}
          fill="none"
          stroke="#fff"
          strokeOpacity={hi(0.08)}
          strokeWidth="1.5"
        />
        <path
          d={`${collarPath(HALF + 10)} ${collarPath(HALF + TAPE - 9)}`}
          fill="none"
          stroke="#000"
          strokeOpacity={sh(0.3)}
          strokeWidth="2.2"
          strokeDasharray="8 5"
        />
      </g>

      {/* Ribbed collar band: base, fine ribs (dashes run across the band), shading. */}
      <path d={collarPath(0)} fill="none" className="jvp-garment-stroke" style={{ stroke: hex }} strokeWidth={RIB} />
      <path d={collarPath(0)} fill="none" stroke="#fff" strokeOpacity={hi(0.045)} strokeWidth={RIB} />
      <path d={collarPath(0)} fill="none" stroke="#000" strokeOpacity={sh(0.17)} strokeWidth={RIB} strokeDasharray="3.2 4.4" />
      <path
        d={collarPath(0)}
        fill="none"
        stroke="#fff"
        strokeOpacity={hi(0.07)}
        strokeWidth={RIB}
        strokeDasharray="1.4 6.2"
        strokeDashoffset="4"
      />
      <path d={collarPath(0)} fill="none" stroke={ref('ribShade')} strokeWidth={RIB} />

      {/* Seams: rib to tape, rib to shoulders (with coverstitch outside). */}
      <path d={collarPath(HALF)} fill="none" stroke="#000" strokeOpacity={sh(0.34)} strokeWidth="2.4" />
      <path d={collarPath(-HALF)} fill="none" stroke="#000" strokeOpacity={sh(0.26)} strokeWidth="2.2" />
      <path d={collarPath(-HALF - 2.4)} fill="none" stroke="#fff" strokeOpacity={hi(0.12)} strokeWidth="1.6" />
      <path
        d={collarPath(-HALF - 14)}
        fill="none"
        stroke="#000"
        strokeOpacity={sh(0.26)}
        strokeWidth="2"
        strokeDasharray="8 5"
      />
    </svg>
  );
}

export const CollarSvg = memo(CollarSvgImpl);
