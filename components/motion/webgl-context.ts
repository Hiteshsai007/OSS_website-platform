/** Unsupported or policy-blocked WebGL must never take down the content. */
export function getDecorativeContext(canvas: HTMLCanvasElement | null) {
  try {
    return canvas?.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    }) ?? null;
  } catch {
    return null;
  }
}
