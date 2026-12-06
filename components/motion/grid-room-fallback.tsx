import gridStyles from "./hero-grid-scan.module.css";

/** A perspective room, not a flat grid, while the supplied WebGL scene loads.
 * Server-rendered geometry also keeps depth visible with WebGL/JS unavailable.
 */
export function GridRoomFallback() {
  const cx = 720;
  const cy = 500;
  const back = 0.2;
  const rings = [1, 0.8, 0.63, 0.49, 0.38, 0.29, back];
  const columns = Array.from({ length: 13 }, (_, index) => index * 120);
  const rows = Array.from({ length: 9 }, (_, index) => index * 125);

  return (
    <>
    <svg className={`${gridStyles.room} oss-grid-room`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox="0 0 1440 1000" preserveAspectRatio="none" fill="none" focusable="false">
      <g className={`${gridStyles.lines} oss-grid-room-lines`} stroke="var(--oss-grid-line, #6c95b4)" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
        {rings.map((scale) => (
          <rect key={scale} x={cx * (1 - scale)} y={cy * (1 - scale)} width={1440 * scale} height={1000 * scale} />
        ))}
        {columns.map((x) => (
          <g key={x}>
            <path d={`M${x},0 L${cx + (x - cx) * back},${cy * (1 - back)}`} />
            <path d={`M${x},1000 L${cx + (x - cx) * back},${cy * (1 + back)}`} />
            <path d={`M${cx + (x - cx) * back},400 V600`} />
          </g>
        ))}
        {rows.map((y) => (
          <g key={y}>
            <path d={`M0,${y} L${cx * (1 - back)},${cy + (y - cy) * back}`} />
            <path d={`M1440,${y} L${cx * (1 + back)},${cy + (y - cy) * back}`} />
            <path d={`M576,${cy + (y - cy) * back} H864`} />
          </g>
        ))}
      </g>
    </svg>
    {/* A separate composited HTML layer avoids repainting the SVG room each frame. */}
    <div className={`${gridStyles.scan} oss-grid-room-scan`} aria-hidden="true" />
    </>
  );
}
