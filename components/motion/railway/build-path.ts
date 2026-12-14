import type { BreakpointMode, BuiltRoute, StationMeasurement } from "./types";

function getTrackX(width: number, side: "left" | "right", mode: BreakpointMode): number {
  if (mode === "mobile") {
    const rightEdge = Math.max(24, width - 14);
    return side === "left" ? rightEdge - 4 : rightEdge;
  }
  if (mode === "tablet") {
    const margin = 22;
    return side === "left" ? margin : Math.max(margin + 20, width - margin);
  }
  // Desktop: sit cleanly in the outer gutter of the max-w-6xl (1152px) content column
  const contentWidth = 1152;
  const gutter = (width - contentWidth) / 2;
  const inset = gutter > 56 ? Math.max(28, gutter - 34) : 26;
  return side === "left" ? inset : Math.max(inset + 40, width - inset);
}

/**
 * Measures [data-station] elements in the journey container and builds a
 * smooth cubic-Bezier S-curve alternating left and right (or edge-aligned on mobile).
 */
export function buildPath(container: HTMLElement, mode: BreakpointMode): BuiltRoute {
  const containerRect = container.getBoundingClientRect();
  const width = Math.max(320, Math.round(containerRect.width));
  const height = Math.max(400, Math.round(container.scrollHeight));

  const stationNodes = Array.from(
    container.querySelectorAll<HTMLElement>("[data-station]"),
  ).filter((el) => el.offsetHeight > 0);

  if (stationNodes.length === 0) {
    return {
      d: `M ${width / 2} 0 L ${width / 2} ${height}`,
      width,
      height,
      stations: [],
      stationMarkers: [],
    };
  }

  const rawStations = stationNodes.map((element, index) => {
    const rect = element.getBoundingClientRect();
    const top = Math.max(0, rect.top - containerRect.top);
    const elHeight = rect.height;
    const stopY = top + Math.min(180, Math.max(60, elHeight * 0.25));
    const side: "left" | "right" = index % 2 === 0 ? "left" : "right";

    return {
      id: element.dataset.station ?? `station-${index}`,
      element,
      top,
      height: elHeight,
      centerY: top + elHeight * 0.5,
      stopY,
      side,
    };
  });

  const startY = Math.max(12, rawStations[0].top - 24);
  const endY = Math.min(height - 20, rawStations[rawStations.length - 1].top + rawStations[rawStations.length - 1].height - 24);
  const totalSpan = Math.max(1, endY - startY);

  const stations: StationMeasurement[] = rawStations.map((s, idx) => {
    const progressCenter = Math.min(0.96, Math.max(0.04, (s.stopY - startY) / totalSpan));
    const prevCenter = idx > 0 ? (rawStations[idx - 1].stopY - startY) / totalSpan : 0;
    const nextCenter =
      idx < rawStations.length - 1
        ? (rawStations[idx + 1].stopY - startY) / totalSpan
        : 1;
    const halfBand = Math.min(
      0.045,
      (progressCenter - prevCenter) * 0.42,
      (nextCenter - progressCenter) * 0.42,
    );
    return {
      ...s,
      progressCenter,
      progressStart: Math.max(0, progressCenter - halfBand),
      progressEnd: Math.min(1, progressCenter + halfBand),
    };
  });

  const stationMarkers: Array<{ x: number; y: number; id: string }> = [];
  const firstX = getTrackX(width, stations[0].side, mode);
  const commands: string[] = [`M ${firstX.toFixed(1)} ${startY.toFixed(1)}`];

  let prevX = firstX;
  let prevY = startY;

  for (let i = 0; i < stations.length; i++) {
    const station = stations[i];
    const targetX = getTrackX(width, station.side, mode);
    const dwellTop = Math.max(prevY + 12, station.stopY - 26);
    const dwellBottom = Math.min(endY - 12, station.stopY + 26);

    if (i === 0) {
      // Smooth entry into first station vertical rail
      const midY = (prevY + dwellTop) * 0.5;
      commands.push(
        `C ${prevX.toFixed(1)} ${midY.toFixed(1)}, ${targetX.toFixed(1)} ${midY.toFixed(1)}, ${targetX.toFixed(1)} ${dwellTop.toFixed(1)}`,
      );
    } else {
      // Smooth S-curve crossing from previous side to this station's side
      const deltaY = dwellTop - prevY;
      const cp1y = prevY + deltaY * 0.45;
      const cp2y = prevY + deltaY * 0.55;
      commands.push(
        `C ${prevX.toFixed(1)} ${cp1y.toFixed(1)}, ${targetX.toFixed(1)} ${cp2y.toFixed(1)}, ${targetX.toFixed(1)} ${dwellTop.toFixed(1)}`,
      );
    }

    // Vertical station stop segment
    commands.push(`L ${targetX.toFixed(1)} ${dwellBottom.toFixed(1)}`);
    stationMarkers.push({ x: targetX, y: station.stopY, id: station.id });

    prevX = targetX;
    prevY = dwellBottom;
  }

  // Smooth exit to bottom of the journey
  if (endY > prevY + 12) {
    commands.push(`L ${prevX.toFixed(1)} ${endY.toFixed(1)}`);
  }

  return {
    d: commands.join(" "),
    width,
    height,
    stations,
    stationMarkers,
  };
}
