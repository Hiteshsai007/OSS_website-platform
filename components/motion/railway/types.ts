export type BreakpointMode = "desktop" | "tablet" | "mobile";

export interface StationMeasurement {
  id: string;
  element: HTMLElement;
  top: number;
  height: number;
  centerY: number;
  stopY: number;
  side: "left" | "right";
  progressStart: number;
  progressCenter: number;
  progressEnd: number;
}

export interface BuiltRoute {
  d: string;
  width: number;
  height: number;
  stations: StationMeasurement[];
  stationMarkers: Array<{ x: number; y: number; id: string }>;
}

export interface TrainRefs {
  root: SVGGElement;
  locomotive: SVGGElement;
  body: SVGGElement;
  windows: SVGGElement;
  headlights: SVGGElement;
  coaches: SVGGElement[];
}
