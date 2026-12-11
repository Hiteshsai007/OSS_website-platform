/**
 * trainPath.js  (no dependencies, no DOM)
 *
 * Describes where the traveler is for a given scroll position.
 *
 *   stops[i] = { cy, x, side }
 *     cy   : page-space Y of the stop's centre (px)
 *     x    : viewport X where the traveler parks at this stop (px)
 *     side : -1 = left lane, +1 = right lane
 *
 * Each segment between two stops has three beats:
 *   0. DWELL   - parked beside the stop (and a little "arrival" scale pulse)
 *   1. DRIFT   - moves down the page and slides a little sideways
 *   2. SPIN    - one full rotation, nearly standing still sideways
 *   3. CROSS   - travels to the other lane, then DWELLs at the next stop
 *
 * Rotation is cumulative, so it never snaps back between segments.
 * Default graphic points DOWN at rotation 0 (the direction of travel).
 */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** smoothstep: 0 below a, 1 above b, eased in between */
export const sm = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Cumulative base rotation at every stop (each segment adds one full turn). */
export function buildBase(stops) {
  const base = [0];
  for (let i = 1; i < stops.length; i++) {
    base.push(base[i - 1] + -stops[i].side * 360);
  }
  return base;
}

/**
 * @param {Array} stops  see above (sorted by cy ascending)
 * @param {Array} base   result of buildBase(stops)
 * @param {number} mid   page-space Y of the viewport centre (scrollY + vh/2)
 * @param {object} opts  dwell: share of each segment spent parked at each end
 *                       reach: px radius used for the arrival pulse at the ends
 */
export function computePose(stops, base, mid, { dwell = 0.22, reach = 280 } = {}) {
  const n = stops.length;

  const parked = (i) => {
    const arrive = 1 - sm(0, reach, Math.abs(mid - stops[i].cy));
    return {
      x: stops[i].x,
      pageY: stops[i].cy,
      rot: base[i],
      scale: 1 + 0.25 * arrive,
      active: arrive > 0.35 ? i : -1,
    };
  };

  if (n === 1 || mid <= stops[0].cy) return parked(0);
  if (mid >= stops[n - 1].cy) return parked(n - 1);

  let i = 0;
  while (i < n - 2 && mid >= stops[i + 1].cy) i++;

  const a = stops[i];
  const b = stops[i + 1];
  const t = (mid - a.cy) / (b.cy - a.cy); // 0..1 across the whole segment
  const u = clamp((t - dwell) / (1 - 2 * dwell), 0, 1); // 0..1 while travelling
  const turn = -b.side; // turn toward the side it is heading to

  // lateral: small drift first, hold while spinning, then the long cross
  const s = 0.2 * sm(0, 0.3, u) + 0.8 * sm(0.6, 1, u);
  const arrive = 1 - sm(0, dwell, Math.min(t, 1 - t));

  return {
    x: a.x + (b.x - a.x) * s,
    pageY: a.cy + (b.cy - a.cy) * sm(0, 1, u),
    rot:
      base[i] +
      turn * 360 * sm(0.3, 0.62, u) + // the spin
      turn * 14 * Math.sin(Math.PI * s), // lean into the turn
    scale: 1 + 0.25 * arrive,
    active: arrive > 0.35 ? (t < 0.5 ? i : i + 1) : -1,
  };
}
