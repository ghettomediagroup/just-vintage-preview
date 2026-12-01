/**
 * Shared geometry for the shirt drawings, in SVG user units.
 *
 * The front tee is drawn in a 1000 x 880 box: a boxy vintage flat-lay, measured
 * from the approved collage mockups (body about two thirds of the full width,
 * short sleeves angled down at about 42 degrees, ribbed crew neck lying in the
 * body with the front dipping). Every HTML overlay (front print,
 * sleeve marks) is positioned in percentages of this same box, so the drawing and
 * the type always scale together.
 */

export const SHIRT_W = 1000;
export const SHIRT_H = 880;

type Pt = readonly [number, number];

/** Mirror a left-half point onto the right half. */
const mx = ([x, y]: Pt): Pt => [SHIRT_W - x, y];
const p = ([x, y]: Pt) => `${x} ${y}`;

/**
 * A crew neck seen from the front, as two half ellipses sharing a center and a
 * width: a shallow back (top) and a deeper front (bottom), so the collar lies
 * in the body with the front dipping, like the photographed flat-lays.
 */
export interface NeckOval {
  cx: number;
  cy: number;
  rx: number;
  /** Height of the back (upper) half. */
  top: number;
  /** Depth of the front (lower) half. */
  bottom: number;
}

/* Left half landmarks (screen left = wearer's right), measured from the approved mockups. */
export const COLLAR: NeckOval = { cx: 500, cy: 40, rx: 122, top: 30, bottom: 50 };
export const NECK_OPENING: NeckOval = { cx: 500, cy: 40, rx: 100, top: 17, bottom: 30 };
/** The shoulder line leaves the back of the collar just under its top edge, so the rib sits in the shirt. */
const COLLAR_JOIN_Y = 16;
const COLLAR_JOIN_DX = COLLAR.rx * Math.sqrt(1 - ((COLLAR_JOIN_Y - COLLAR.cy) / COLLAR.top) ** 2);
export const COLLAR_L: Pt = [+(COLLAR.cx - COLLAR_JOIN_DX).toFixed(1), COLLAR_JOIN_Y];
export const SHOULDER_L: Pt = [168, 76];
export const SLEEVE_TIP_L: Pt = [20, 222];
export const CUFF_INNER_L: Pt = [128, 372];
export const UNDERARM_L: Pt = [160, 352];
export const ARMPIT_L: Pt = [172, 358];
export const HEM_L: Pt = [172, 834];
const HEM_DIP = 843;

/* Curve controls, shared by the outline and the seams and shading that follow it. */
/** Slight outward bow of the top edge of the sleeve. */
export const SLEEVE_TOP_CTRL_L: Pt = [87, 142];
/** Rounds the underarm into the side seam. */
export const ARMPIT_CTRL_L: Pt = [170, 349];
/** Armhole seam, bowing toward the body. */
export const ARMHOLE_CTRL_L: Pt = [200, 215];
/** Side seam controls: the body flares a touch toward the hem. */
export const SIDE_CTRL_L: readonly [Pt, Pt] = [
  [180, 530],
  [175, 700],
];

/** Outline of the whole tee (body, sleeves and collar), clockwise from the left collar join. */
export const SHIRT_PATH = [
  `M ${p(COLLAR_L)}`,
  `L ${p(SHOULDER_L)}`,
  `Q ${p(SLEEVE_TOP_CTRL_L)} ${p(SLEEVE_TIP_L)}`,
  `L ${p(CUFF_INNER_L)}`,
  `L ${p(UNDERARM_L)}`,
  `Q ${p(ARMPIT_CTRL_L)} ${p(ARMPIT_L)}`,
  `C ${p(SIDE_CTRL_L[0])} ${p(SIDE_CTRL_L[1])} ${p(HEM_L)}`,
  `Q 500 ${HEM_DIP} ${p(mx(HEM_L))}`,
  `C ${p(mx(SIDE_CTRL_L[1]))} ${p(mx(SIDE_CTRL_L[0]))} ${p(mx(ARMPIT_L))}`,
  `Q ${p(mx(ARMPIT_CTRL_L))} ${p(mx(UNDERARM_L))}`,
  `L ${p(mx(CUFF_INNER_L))}`,
  `L ${p(mx(SLEEVE_TIP_L))}`,
  `Q ${p(mx(SLEEVE_TOP_CTRL_L))} ${p(mx(SHOULDER_L))}`,
  `L ${p(mx(COLLAR_L))}`,
  `A ${COLLAR.rx} ${COLLAR.top} 0 0 0 ${p(COLLAR_L)}`,
  'Z',
].join(' ');

/** A neck oval grown (or shrunk, when negative) by `by` units all round. */
function grown(o: NeckOval, by: number): NeckOval {
  return { cx: o.cx, cy: o.cy, rx: o.rx + by, top: o.top + by, bottom: o.bottom + by };
}

/** Closed outline of a neck oval, for clip shapes, fills and even-odd rings. */
export function ovalPath(o: NeckOval, by = 0): string {
  const g = grown(o, by);
  const l = `${g.cx - g.rx} ${g.cy}`;
  const r = `${g.cx + g.rx} ${g.cy}`;
  return `M ${l} A ${g.rx} ${g.top} 0 0 1 ${r} A ${g.rx} ${g.bottom} 0 0 1 ${l} Z`;
}

/** Back (upper) edge of a neck oval, left to right. */
export function ovalTop(o: NeckOval, by = 0): string {
  const g = grown(o, by);
  return `M ${g.cx - g.rx} ${g.cy} A ${g.rx} ${g.top} 0 0 1 ${g.cx + g.rx} ${g.cy}`;
}

/** Front (lower) edge of a neck oval, left to right. */
export function ovalBottom(o: NeckOval, by = 0): string {
  const g = grown(o, by);
  return `M ${g.cx - g.rx} ${g.cy} A ${g.rx} ${g.bottom} 0 0 0 ${g.cx + g.rx} ${g.cy}`;
}

/** Halfway between two neck ovals (the middle of the rib band). */
export function ovalBetween(a: NeckOval, b: NeckOval): NeckOval {
  return { cx: (a.cx + b.cx) / 2, cy: (a.cy + b.cy) / 2, rx: (a.rx + b.rx) / 2, top: (a.top + b.top) / 2, bottom: (a.bottom + b.bottom) / 2 };
}

/** Point offset from a line toward the shoulder side, used for cuff hem stitching. */
function offsetLine(a: Pt, b: Pt, distance: number): [Pt, Pt] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  // Normal pointing up and toward the body (into the sleeve).
  const nx = dy / len;
  const ny = -dx / len;
  return [
    [a[0] + nx * distance, a[1] + ny * distance],
    [b[0] + nx * distance, b[1] + ny * distance],
  ];
}

/** Cuff hem lines for the screen-left sleeve, as [start, end] pairs at the given offsets. */
export function cuffLineL(distance: number): [Pt, Pt] {
  // Extend a little past both ends; the silhouette clip trims the overshoot.
  const [a, b] = offsetLine(SLEEVE_TIP_L, CUFF_INNER_L, distance);
  const ext = 14;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  return [
    [a[0] - (dx / len) * ext, a[1] - (dy / len) * ext],
    [b[0] + (dx / len) * ext, b[1] + (dy / len) * ext],
  ];
}

export const mirrorPoint = mx;

/**
 * Print area of a design with a portrait, as percentages of the shirt box. It
 * runs from below the collar to the hem, like the approved mockups: the quote's
 * first line starts about 15% of the shirt width below the front neckline
 * (the mockups measure 13% to 21%), and the portrait stands on the hem so its
 * faded shoulders meet the bottom of the shirt (the area ends at the hem
 * edge, y 838).
 */
export const PRINT_AREA = {
  left: 22,
  top: 26,
  width: 56,
  height: 69.2,
} as const;

/**
 * Print area of a type-only design: the quote and attribution are centered in
 * it, which puts the whole design on the chest (center about 40% down the
 * shirt), a little lower than the type of a portrait design.
 */
export const TYPE_AREA = {
  left: 22,
  top: 19,
  width: 56,
  height: 42,
} as const;

/** Front neckline (bottom of the collar rib at the center), in user units. */
export const NECKLINE_Y = COLLAR.cy + COLLAR.bottom;

/**
 * Sleeve mark placement on the front view. The year sits on the screen-left sleeve
 * (wearer's right) and the Greek letters on the screen-right sleeve (wearer's left),
 * both turned to follow the angle of the sleeve hem like the approved mockups.
 */
export const SLEEVE_MARK = {
  x: 118,
  y: 262,
  angle: 30,
  /** Font size as a share of the shirt width (cqi of the shirt container). */
  size: 4.3,
} as const;

/**
 * Close-up crops of each sleeve for the Sleeves view (same drawing, zoomed in).
 * The right crop mirrors the left one.
 */
export const SLEEVE_CROP = { x: -44, y: 40, w: 300, h: 360 } as const;
export const SLEEVE_CROP_R = { ...SLEEVE_CROP, x: SHIRT_W - SLEEVE_CROP.x - SLEEVE_CROP.w } as const;

/** Inside collar view box. */
export const COLLAR_VIEW_W = 1000;
export const COLLAR_VIEW_H = 620;
