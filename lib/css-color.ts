export type Rgb = [number, number, number];
export type Rgba = [number, number, number, number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(\s*([^)]+)\)$/i;
const HSL = /^hsla?\(\s*([^)]+)\)$/i;

const channel = (raw: string): number | null => {
  const value = raw.trim();
  if (!value) return null;
  if (value.endsWith('%')) {
    const percent = Number.parseFloat(value.slice(0, -1));
    return Number.isFinite(percent) ? clamp01(percent / 100) : null;
  }
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? clamp01(number / 255) : null;
};

const hue = (raw: string): number | null => {
  const value = raw.trim();
  if (!value) return null;
  if (value.endsWith('turn')) {
    const turns = Number.parseFloat(value.slice(0, -4));
    return Number.isFinite(turns) ? turns * 360 : null;
  }
  if (value.endsWith('rad')) {
    const radians = Number.parseFloat(value.slice(0, -3));
    return Number.isFinite(radians) ? (radians * 180) / Math.PI : null;
  }
  if (value.endsWith('grad')) {
    const gradians = Number.parseFloat(value.slice(0, -4));
    return Number.isFinite(gradians) ? gradians * 0.9 : null;
  }
  const degrees = Number.parseFloat(value);
  return Number.isFinite(degrees) ? degrees : null;
};

const percent = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined) return fallback;
  const value = raw.trim();
  const number = Number.parseFloat(value.endsWith('%') ? value.slice(0, -1) : value);
  return Number.isFinite(number) ? clamp01(number / 100) : fallback;
};

/** Alpha accepts `0.5`, `50%`, or an omitted value (opaque). */
const alpha = (raw: string | undefined): number | null => {
  if (raw === undefined) return 1;
  const value = raw.trim();
  if (!value) return null;
  if (value.endsWith('%')) {
    const p = Number.parseFloat(value.slice(0, -1));
    return Number.isFinite(p) ? clamp01(p / 100) : null;
  }
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? clamp01(n) : null;
};

const hslToRgb = (h: number, s: number, l: number): Rgb => {
  const hueValue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hueValue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    hueValue < 60
      ? [c, x, 0]
      : hueValue < 120
        ? [x, c, 0]
        : hueValue < 180
          ? [0, c, x]
          : hueValue < 240
            ? [0, x, c]
            : hueValue < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [clamp01(r + m), clamp01(g + m), clamp01(b + m)];
};

/** Splits `a b c / d` style arguments while keeping `%` and unit suffixes intact. */
const splitChannels = (source: string): string[] =>
  source
    .replace(/\//g, ' ')
    .split(/[\s,]+/)
    .map(part => part.trim())
    .filter(Boolean);

/**
 * Parses a colour author string into normalised RGBA without ever handing it to
 * a canvas `fillStyle`, so untrusted theme/admin values cannot reach a DOM sink.
 * Supports hex and the rgb()/hsl() function forms (comma and space-separated
 * `a b c / alpha` syntax) that the motion components use, including their alpha
 * channels; anything else falls back to `null` so callers can pick a safe
 * default.
 */
export const cssColorToRgba = (input: string): Rgba | null => {
  const value = input.trim();
  if (!value) return null;
  if (HEX.test(value)) {
    const hex = value.slice(1);
    const expand = (part: string) => Number.parseInt(part.length === 1 ? part + part : part, 16) / 255;
    if (hex.length === 3 || hex.length === 4) {
      return [expand(hex[0]), expand(hex[1]), expand(hex[2]), hex.length === 4 ? expand(hex[3]) : 1];
    }
    return [
      expand(hex.slice(0, 2)),
      expand(hex.slice(2, 4)),
      expand(hex.slice(4, 6)),
      hex.length === 8 ? expand(hex.slice(6, 8)) : 1
    ];
  }
  const rgbMatch = RGB.exec(value);
  if (rgbMatch) {
    const parts = splitChannels(rgbMatch[1]);
    if (parts.length < 3 || parts.length > 4) return null;
    const channels = parts.slice(0, 3).map(channel);
    if (channels.some(part => part === null)) return null;
    const a = alpha(parts[3]);
    if (a === null) return null;
    return [channels[0] as number, channels[1] as number, channels[2] as number, a];
  }
  const hslMatch = HSL.exec(value);
  if (hslMatch) {
    const parts = splitChannels(hslMatch[1]);
    if (parts.length < 3 || parts.length > 4) return null;
    const h = hue(parts[0]);
    if (h === null) return null;
    const a = alpha(parts[3]);
    if (a === null) return null;
    return [...hslToRgb(h, percent(parts[1], 0), percent(parts[2], 0)), a];
  }
  return null;
};

/**
 * RGB-only view of {@link cssColorToRgba}. Zero-alpha colours are transparent,
 * so they parse to `null` instead of an opaque-looking triple.
 */
export const cssColorToRgb = (input: string): Rgb | null => {
  const rgba = cssColorToRgba(input);
  if (!rgba || rgba[3] <= 0) return null;
  return [rgba[0], rgba[1], rgba[2]];
};
