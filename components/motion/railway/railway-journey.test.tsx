// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { describe, expect, it } from "vitest";
import { buildPath } from "./build-path";
import { createJourneyTimeline, remapProgress, setupStations } from "./journey-timeline";
import { RailwayJourney } from "./railway-journey";
import { TrainSvg } from "./train-svg";
import type { StationMeasurement } from "./types";

function makeStation(id: string, start: number, center: number, end: number): StationMeasurement {
  const element = document.createElement("div");
  element.dataset.station = id;
  return {
    id,
    element,
    top: center * 1000,
    height: 200,
    centerY: center * 1000 + 100,
    stopY: center * 1000 + 60,
    side: "left",
    progressStart: start,
    progressCenter: center,
    progressEnd: end,
  };
}

describe("railway journey + ScrollStack", () => {
  it("remaps progress with station plateaus and monotonicity", () => {
    const stations = [
      makeStation("s1", 0.15, 0.2, 0.25),
      makeStation("s2", 0.55, 0.6, 0.65),
    ];

    const mid1a = remapProgress(0.19, stations);
    const mid1b = remapProgress(0.21, stations);
    expect(mid1a).toBeCloseTo(0.2, 5);
    expect(mid1b).toBeCloseTo(0.2, 5);

    let prev = 0;
    for (let i = 0; i <= 100; i++) {
      const val = remapProgress(i / 100, stations);
      expect(val).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = val;
    }
  });

  it("tracks one active station at a time with no glow or flip classes", () => {
    const s1 = makeStation("s1", 0.15, 0.2, 0.25);
    const s2 = makeStation("s2", 0.55, 0.6, 0.65);
    const stations = [s1, s2];
    const activeRef = { current: null as string | null };

    setupStations(stations, 0.2, activeRef);
    expect(activeRef.current).toBe("s1");
    expect(s1.element.className).toBe("");

    setupStations(stations, 0.4, activeRef);
    expect(activeRef.current).toBeNull();

    setupStations(stations, 0.6, activeRef);
    expect(activeRef.current).toBe("s2");
    expect(s2.element.className).toBe("");
  });

  it("renders custom SVG locomotive without coaches or wheels", () => {
    const { container } = render(
      <svg>
        <TrainSvg />
      </svg>,
    );
    expect(container.querySelector("#train-locomotive")).toBeInTheDocument();
    expect(container.querySelector("#train-body")).toBeInTheDocument();
    expect(container.querySelector("#train-windows")).toBeInTheDocument();
    expect(container.querySelector("#train-headlights")).toBeInTheDocument();
    expect(container.querySelector("#train-coach-1")).toBeNull();
    expect(container.querySelector("#train-coach-2")).toBeNull();
    expect(container.querySelectorAll(".train-wheel-set").length).toBe(0);
  });

  it("mounts and unmounts RailwayJourney cleanly with zero leftover ScrollTriggers", () => {
    const before = ScrollTrigger.getAll().length;
    const { unmount } = render(
      <RailwayJourney>
        <div data-station="featured_projects">
          <h2>Featured</h2>
        </div>
      </RailwayJourney>,
    );
    unmount();
    expect(ScrollTrigger.getAll().length).toBe(before);
  });

  it("builds alternating desktop route and right-edge mobile route", () => {
    const container = document.createElement("div");
    container.getBoundingClientRect = () =>
      ({ width: 1200, height: 1000, top: 0, left: 0, right: 1200, bottom: 1000, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    Object.defineProperty(container, "scrollHeight", { value: 1000 });

    ["s1", "s2"].forEach((id, i) => {
      const s = document.createElement("div");
      s.dataset.station = id;
      Object.defineProperty(s, "offsetHeight", { value: 300 });
      s.getBoundingClientRect = () =>
        ({ width: 1200, height: 300, top: i * 400 + 50, left: 0, right: 1200, bottom: i * 400 + 350, x: 0, y: i * 400 + 50, toJSON: () => {} }) as DOMRect;
      container.appendChild(s);
    });

    const desktopRoute = buildPath(container, "desktop");
    expect(desktopRoute.stationMarkers).toHaveLength(2);
    expect(desktopRoute.stationMarkers[0].x).toBeLessThan(200);
    expect(desktopRoute.stationMarkers[1].x).toBeGreaterThan(1000);

    container.getBoundingClientRect = () =>
      ({ width: 390, height: 1000, top: 0, left: 0, right: 390, bottom: 1000, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    const mobileRoute = buildPath(container, "mobile");
    expect(mobileRoute.stationMarkers[0].x).toBeGreaterThan(350);
    expect(mobileRoute.stationMarkers[1].x).toBeGreaterThan(350);
  });

  it("cleans up ScrollTriggers created by createJourneyTimeline", () => {
    const container = document.createElement("div");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M 10 0 L 10 500");
    (path as unknown as { getTotalLength: () => number }).getTotalLength = () => 500;
    (path as unknown as { getPointAtLength: (d: number) => DOMPoint }).getPointAtLength = (d: number) =>
      ({ x: 10, y: d }) as DOMPoint;
    svg.appendChild(path);

    const trainRoot = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const before = ScrollTrigger.getAll().length;
    const controller = createJourneyTimeline({
      container,
      pathEl: path,
      trainRoot,
      route: { d: "M 10 0 L 10 500", width: 400, height: 500, stations: [], stationMarkers: [] },
      mode: "desktop",
    });
    expect(ScrollTrigger.getAll().length).toBeGreaterThan(before);
    controller.cleanup();
    expect(ScrollTrigger.getAll().length).toBe(before);
  });
});
