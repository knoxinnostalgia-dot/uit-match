export function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

export function smoothstep(start: number, end: number, x: number) {
  const t = clamp01((x - start) / (end - start));
  return t * t * (3 - 2 * t);
}

// Both the renderer and the type use the same eased playhead.
export const revealHands = (progress: number) => smoothstep(0.54, 0.96, progress);
