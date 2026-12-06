import { describe, expect, it } from "vitest";
import { cssColorToRgb } from "./css-color";

describe("cssColorToRgb", () => {
  it("parses short and long hex colours", () => {
    expect(cssColorToRgb("#fff")).toEqual([1, 1, 1]);
    expect(cssColorToRgb("#000")).toEqual([0, 0, 0]);
    const [r, g, b] = cssColorToRgb("#2da44e") ?? [];
    expect(r).toBeCloseTo(0x2d / 255, 5);
    expect(g).toBeCloseTo(0xa4 / 255, 5);
    expect(b).toBeCloseTo(0x4e / 255, 5);
  });

  it("ignores hex alpha channels", () => {
    expect(cssColorToRgb("#ffffff80")).toEqual([1, 1, 1]);
    expect(cssColorToRgb("#ff000080")?.[0]).toBeCloseTo(1, 5);
  });

  it("parses rgb() with numbers, percentages and alpha", () => {
    const rgb = cssColorToRgb("rgb(255, 128, 0)") ?? [];
    expect(rgb[0]).toBeCloseTo(1, 5);
    expect(rgb[1]).toBeCloseTo(128 / 255, 5);
    expect(rgb[2]).toBe(0);
    expect(cssColorToRgb("rgba(0 255 0 / 0.5)")?.[1]).toBeCloseTo(1, 5);
    expect(cssColorToRgb("rgb(100%, 50%, 0%)")?.[1]).toBeCloseTo(0.5, 5);
  });

  it("parses hsl() colours", () => {
    const red = cssColorToRgb("hsl(0, 100%, 50%)") ?? [];
    expect(red[0]).toBeCloseTo(1, 5);
    expect(red[1]).toBeCloseTo(0, 5);
    expect(red[2]).toBeCloseTo(0, 5);
    const blue = cssColorToRgb("hsl(240 100% 50% / 0.4)") ?? [];
    expect(blue[2]).toBeCloseTo(1, 5);
  });

  it("returns null for unsupported or invalid values", () => {
    expect(cssColorToRgb("")).toBeNull();
    expect(cssColorToRgb("not-a-colour")).toBeNull();
    expect(cssColorToRgb("url(javascript:alert(1))")).toBeNull();
    expect(cssColorToRgb("rgb(255, )")).toBeNull();
    expect(cssColorToRgb("hsl(nope, 100%, 50%)")).toBeNull();
  });
});
