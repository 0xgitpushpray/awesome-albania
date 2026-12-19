// The route map in the header: a furgon line from Prishtinë to Sarandë,
// stopping once for each section of the list. Shapes come from map-shapes.ts;
// the projection here must match scripts/build-map.mjs.

import { MAP_W, MAP_H } from './map-shapes';

const PROJ = { lon0: 19.0, lat1: 43.35, k: Math.cos((41.4 * Math.PI) / 180), scale: 260 };
const project = (lat: number, lon: number): [number, number] => [
  (lon - PROJ.lon0) * PROJ.k * PROJ.scale,
  (PROJ.lat1 - lat) * PROJ.scale,
];

type Town = { name: string; lat: number; lon: number; stop: boolean; side: 'left' | 'right' };

// In road order: the Nation's Highway from Prishtinë to Tiranë, then down the coast.
// `stop` marks the preferred stops; `side` is where the town's label sits.
const TOWNS: Town[] = [
  { name: 'Prishtinë', lat: 42.6629, lon: 21.1655, stop: true, side: 'right' },
  { name: 'Prizren', lat: 42.2139, lon: 20.7397, stop: true, side: 'right' },
  { name: 'Kukës', lat: 42.0769, lon: 20.4219, stop: true, side: 'left' },
  { name: 'Rrëshen', lat: 41.7675, lon: 19.8756, stop: false, side: 'left' },
  { name: 'Tiranë', lat: 41.3275, lon: 19.8187, stop: true, side: 'right' },
  { name: 'Durrës', lat: 41.3231, lon: 19.4414, stop: true, side: 'left' },
  { name: 'Fier', lat: 40.7239, lon: 19.5562, stop: true, side: 'right' },
  { name: 'Vlorë', lat: 40.4661, lon: 19.4914, stop: true, side: 'left' },
  { name: 'Himarë', lat: 40.1017, lon: 19.7447, stop: false, side: 'right' },
  { name: 'Sarandë', lat: 39.8756, lon: 20.0053, stop: true, side: 'right' },
];

const r = (n: number) => Math.round(n * 10) / 10;

/** Which towns are stops when the list has `n` sections. */
function stopIndices(n: number): number[] {
  const preferred = TOWNS.flatMap((t, i) => (t.stop ? [i] : []));
  if (n === preferred.length) return preferred;
  if (n > TOWNS.length) throw new Error(`The route map has ${TOWNS.length} towns but the list has ${n} sections.`);
  // Otherwise spread the stops evenly along the whole road.
  return Array.from({ length: n }, (_, i) => Math.round((i * (TOWNS.length - 1)) / Math.max(1, n - 1)));
}

/** A smooth road through the towns (Catmull–Rom), cut into one leg per stop-to-stop run. */
export function buildRoute(n: number) {
  const pts = TOWNS.map((t) => project(t.lat, t.lon));
  const seg = (i: number) => {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const T = 0.5 / 3; // tension 0.5, as a Bézier handle
    const c1 = [p1[0] + (p2[0] - p0[0]) * T, p1[1] + (p2[1] - p0[1]) * T];
    const c2 = [p2[0] - (p3[0] - p1[0]) * T, p2[1] - (p3[1] - p1[1]) * T];
    return `C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(p2[0])} ${r(p2[1])}`;
  };

  const stops = stopIndices(n);
  const legs: string[] = [];
  for (let s = 0; s < stops.length - 1; s++) {
    let d = `M${r(pts[stops[s]][0])} ${r(pts[stops[s]][1])}`;
    for (let i = stops[s]; i < stops[s + 1]; i++) d += seg(i);
    legs.push(d);
  }
  const whole = `M${r(pts[0][0])} ${r(pts[0][1])}` + pts.slice(0, -1).map((_, i) => seg(i)).join('');

  const towns = TOWNS.map((t, i) => ({
    name: t.name,
    side: t.side,
    x: r(pts[i][0]),
    y: r(pts[i][1]),
    // percentages of the map box, for HTML labels laid over the SVG
    left: r((pts[i][0] / MAP_W) * 100),
    top: r((pts[i][1] / MAP_H) * 100),
    stop: stops.indexOf(i), // -1 when the van only passes through
  }));

  return { legs, whole, towns, width: MAP_W, height: MAP_H };
}
