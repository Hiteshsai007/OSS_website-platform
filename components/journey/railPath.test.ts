import { describe, expect, it } from "vitest";
import {
  buildRailSegments,
  clamp,
  joinRailSegments,
  stationFractions,
} from "@/components/journey/railPath";

describe("journey rail geometry", () => {
  it("clamps values into range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it("builds one segment per gap and starts/ends on the stations", () => {
    const points = [
      { x: 100, y: 0 },
      { x: 1300, y: 900 },
      { x: 100, y: 1800 },
    ];
    const segments = buildRailSegments(points, 0.35);

    expect(segments).toHaveLength(2);
    expect(segments[0].startsWith("M100,0")).toBe(true);
    expect(segments[0].endsWith("1300,900")).toBe(true);
    expect(segments[1].startsWith("M1300,900")).toBe(true);
    expect(segments[1].endsWith("100,1800")).toBe(true);
  });

  it("keeps the tangents vertical at the stations when the lane changes", () => {
    const [segment] = buildRailSegments(
      [
        { x: 100, y: 0 },
        { x: 1300, y: 900 },
      ],
      0.35,
    );

    // Cubic control points must share the x of their station so the traveler
    // leaves and arrives vertically (no sharp corners).
    expect(segment).toContain("C100,315 1300,585 1300,900");
  });

  it("uses a straight run when both stations share a lane", () => {
    const [segment] = buildRailSegments(
      [
        { x: 40, y: 0 },
        { x: 40, y: 500 },
      ],
      0.35,
    );

    expect(segment).toBe("M40,0 L40,500");
  });

  it("joins the segments into a single continuous subpath", () => {
    const joined = joinRailSegments([
      "M100,0 C100,315 1300,585 1300,900",
      "M1300,900 C1300,1215 100,1485 100,1800",
    ]);

    expect(joined.match(/M/g)).toHaveLength(1);
    expect(joined).toBe(
      "M100,0 C100,315 1300,585 1300,900 C1300,1215 100,1485 100,1800",
    );
  });

  it("maps cumulative segment lengths to station fractions", () => {
    expect(stationFractions([100, 100, 200])).toEqual([0, 0.25, 0.5, 1]);
    expect(stationFractions([0, 0])).toEqual([0, 0, 0]);
  });
});
