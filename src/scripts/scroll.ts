// One requestAnimationFrame loop for everything the scroll drives. It runs only
// while the page is scrolling or something is still settling, then sleeps.
// Subscribers read layout, write styles, and return true while they still need frames.

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
/** Where v sits between a and b, clamped to 0–1. */
export const range = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
export const smoothstep = (t: number) => t * t * (3 - 2 * t);
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

type Sub = (dt: number) => boolean | void;
const subs = new Set<Sub>();
let raf = 0;
let last = 0;
let quietSince = 0;

function loop(time: number) {
  const dt = last ? Math.min(64, time - last) : 16.7;
  last = time;
  let busy = false;
  for (const fn of subs) if (fn(dt)) busy = true;
  // Keep going a moment after the last scroll event, so a fling's tail is drawn.
  if (busy || time - quietSince < 160) raf = requestAnimationFrame(loop);
  else raf = last = 0;
}

export function wake() {
  quietSince = performance.now();
  if (!raf) raf = requestAnimationFrame(loop);
}

export function onFrame(fn: Sub) {
  subs.add(fn);
  wake();
  return () => subs.delete(fn);
}

addEventListener('scroll', wake, { passive: true });
addEventListener('resize', wake, { passive: true });
