/**
 * Pure geometry for the scroll journey rail.
 *
 * No DOM, no colours, no animation: given the station centres it returns the
 * SVG cubic-Bézier segments that connect them. Each segment leaves and enters
 * its station vertically, then swings across to the other lane in the middle,
 * which gives the "curve around the corner / rotate ~90°" read of a journey
 * without any sharp corners.
 */

export type RailPoint = { x: number; y: number };

const round = (value: number) => Math.round(value * 100) / 100;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildRailSegments(
  points: RailPoint[],
  curve = 0.35,
): string[] {
  const c = clamp(curve, 0.1, 0.9);
  const segments: string[] = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;

    // Same lane (or a tiny sway / upward gap): a plain vertical run.
    if (Math.abs(dx) < 0.5 || dy <= 0) {
      segments.push(`M${round(a.x)},${round(a.y)} L${round(b.x)},${round(b.y)}`);
      continue;
    }

    segments.push(
      `M${round(a.x)},${round(a.y)}` +
        ` C${round(a.x)},${round(a.y + dy * c)}` +
        ` ${round(b.x)},${round(b.y - dy * c)}` +
        ` ${round(b.x)},${round(b.y)}`,
    );
  }

  return segments;
}

/** One continuous path: the first `M` plus the remaining commands. */
export function joinRailSegments(segments: string[]): string {
  if (!segments.length) return "";
  const [first, ...rest] = segments;
  return (
    first +
    rest
      .map((segment) => " " + segment.replace(/^M[^ ]+\s*/, ""))
      .join("")
  );
}

/** Cumulative fraction of the whole rail at every station (for MotionPath). */
export function stationFractions(lengths: number[]): number[] {
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= 0) return Array.from({ length: lengths.length + 1 }, () => 0);

  const fractions = [0];
  let running = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    running += lengths[i];
    fractions.push(running / total);
  }
  return fractions;
}
