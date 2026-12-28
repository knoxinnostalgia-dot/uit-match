export function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

export function smoothstep(start: number, end: number, x: number) {
  const t = clamp01((x - start) / (end - start));
  return t * t * (3 - 2 * t);
}

// The last stop holds contact until a fresh gesture opens sign-in.
export const CONTACT = 1.6;
export const HOLD = 1.72;
export const stops = [0, 1, HOLD, 2];
export const stage = (p: number) => p < 0.76 ? 0 : p < CONTACT ? 1 : 2;
export const revealHands = (p: number) => smoothstep(0.53, 0.99, p);
export const reach = (p: number) => smoothstep(1, CONTACT, p);
export const turn = (p: number) => smoothstep(0, 0.84, p);
export const beatPeriod = 0.98;

export function beatAt(seconds: number) {
  const phase = (seconds / beatPeriod) % 1;
  const wave = (center: number, width: number) => Math.exp(-(((phase - center) / width) ** 2));
  return wave(0.21, 0.064) + 0.47 * wave(0.43, 0.083);
}
