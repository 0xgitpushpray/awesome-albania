// The ride: while the header is pinned, scrolling drives a furgon along the line
// from Prishtinë to Sarandë. At each stop the windshield board is re-lettered with
// that section of the list. A search or filter takes over the board and lights
// the stops that have matches instead.
//
// Beats, in scroll progress p (0 at the top, 1 when the pin lets go):
//   0.00–0.01  at rest: "All destinations", scroll to ride
//   0.01       the first notch of scroll lights the first stop
//   0.04–0.90  the ride: one equal slice per leg, travel first, then a hold at the stop
//   0.93–1.00  end of the line: the board hands over to the destination boards below
// A stop counts as reached when its leg is 90% driven, so the dot, the plate and
// the board always agree on where the van is.

import { onFrame, wake, clamp, range, smoothstep } from './scroll';
import { reletter } from './board';

type Stop = { id: string; name: string; sq: string; count: number; via: string; town: string };
export type Headed = { dest: string; via: string; count: number; lit: Set<string>; searching: boolean };

const START = 0.01;
const RIDE: [number, number] = [0.04, 0.9];
const END = 0.93;
const TRAVEL = 0.55; // share of each slice spent moving; the rest is spent at the stop
const ARRIVE = 0.9; // share of a leg's scroll in which the travel happens
const REACH = 9; // map units from a stop at which the van's dot covers it
const SMOOTH = 0.16; // how quickly the drawing catches up with the scrollbar, per 60 Hz frame
const SETTLE = 400; // ms after the last keystroke before the board is re-lettered

const pad2 = (n: number) => String(n).padStart(2, '0');
const plural = (n: number) => (n === 1 ? 'stop' : 'stops');

export function initRide() {
  const ride = document.querySelector<HTMLElement>('#ride');
  if (!ride) return null;

  const pin = ride.querySelector<HTMLElement>('.ride-pin')!;
  const stops: Stop[] = JSON.parse(ride.dataset.stops!);
  const total = Number(ride.dataset.total);
  const N = stops.length;
  const byStop = <T extends Element>(sel: string) =>
    [...ride.querySelectorAll<T>(sel)].sort(
      (a, b) => Number((a as any).dataset.stop) - Number((b as any).dataset.stop),
    );

  const inks = [...ride.querySelectorAll<SVGPathElement>('.line-ink')];
  const cases = [...ride.querySelectorAll<SVGPathElement>('.line-case')];
  const lengths = inks.map((p) => p.getTotalLength());
  const dots = byStop<SVGCircleElement>('.stop-dot');
  const tags = byStop<HTMLElement>('.town-tag.is-stop');
  const steps = [...ride.querySelectorAll<HTMLElement>('.ride-steps li')];
  const rider = ride.querySelector<SVGGElement>('.rider')!;
  const where = ride.querySelector<HTMLElement>('.ride-where')!;
  const tally = ride.querySelector<HTMLElement>('.ride-tally')!;
  const sign = ride.querySelector<HTMLElement>('.ride-sign')!;
  const signText = sign.querySelector<HTMLElement>('.board-text')!;
  const signVia = sign.querySelector<HTMLElement>('.board-via-text')!;
  const signNum = sign.querySelector<HTMLElement>('.board-num')!;
  const signUnit = sign.querySelector<HTMLElement>('.board-unit')!;
  const jump = ride.querySelector<HTMLAnchorElement>('.ride-jump')!;
  const jumpText = jump.querySelector<HTMLElement>('.ride-jump-text')!;
  const allVia = stops.map((s) => s.name).join(' – ');
  const passedBefore = stops.map((_, i) => stops.slice(0, i + 1).reduce((a, s) => a + s.count, 0));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const stopPoint = (i: number) => {
    const d = dots[i];
    return { x: Number(d.getAttribute('cx')), y: Number(d.getAttribute('cy')) };
  };

  let headed: Headed | null = null;
  let shown = -1; // drawn progress, eased toward the scroll position
  let lettered = signText.textContent ?? '';

  // ── Board ──
  // While someone types, the board just updates; it is re-lettered once the query settles.
  let settle = 0;
  function letter(dest: string, via: string, count: number, whereText: string, tallyHtml: string, typing = false) {
    signVia.textContent = via;
    signNum.textContent = String(count);
    signUnit.textContent = plural(count);
    where.textContent = whereText;
    tally.innerHTML = tallyHtml;
    if (dest === signText.textContent) return;
    signText.textContent = dest;
    clearTimeout(settle);
    if (typing) settle = window.setTimeout(() => reletterOnce(dest, false), SETTLE);
    else reletterOnce(dest);
  }
  function reletterOnce(dest: string, wipe = true) {
    if (dest === lettered || dest !== signText.textContent) return;
    lettered = dest;
    reletter(sign, signText, { wipe });
  }

  // ── Stops on the map ──
  let marked = '';
  function mark(passed: number, current: number, lit?: Set<string>) {
    const key = `${passed}:${current}:${lit ? [...lit].join(',') : ''}`;
    if (key === marked) return;
    marked = key;
    stops.forEach((s, i) => {
      const isCurrent = lit ? lit.has(s.id) : i === current;
      const isPassed = !lit && i < passed && !isCurrent;
      for (const el of [dots[i], tags[i]]) {
        el.classList.toggle('is-current', isCurrent);
        el.classList.toggle('is-passed', isPassed);
      }
      steps[i]?.classList.toggle('is-current', isCurrent);
      steps[i]?.classList.toggle('is-passed', isPassed);
    });
  }

  function drawLegs(t: (i: number) => number) {
    inks.forEach((ink, i) => {
      const off = String(1 - t(i));
      ink.style.strokeDashoffset = off;
      cases[i].style.strokeDashoffset = off;
    });
  }

  // ── One frame of the ride, at drawn progress p ──
  function render(p: number) {
    const legs = N - 1;
    const u = range(p, RIDE[0], RIDE[1]) * legs; // 0 → number of legs
    const driven = (i: number) => clamp((u - i) / TRAVEL); // how far along leg i (stop i → i + 1)
    // Reduced motion: no travel between stops; each leg appears whole on arrival.
    const step = reduceMotion.matches;
    // The van pulls away gently and brakes into each stop (smoothstep over the
    // travel share). A stop counts as reached once the van's dot covers the stop's
    // dot, so the plate and the board change as the eye sees the van arrive; the
    // dot keeps rolling into place, with no snap.
    const legT = (i: number) => (step ? (driven(i) >= ARRIVE ? 1 : 0) : smoothstep(clamp(driven(i) / ARRIVE)));
    const reached = (i: number) => (1 - legT(i)) * lengths[i] <= REACH;
    drawLegs(legT);

    // Stops reached so far, and the van: on the first leg not yet finished, or at its stop.
    let arrived = p >= START ? 1 : 0;
    for (let i = 0; i < legs && reached(i); i++) arrived++;
    let leg = 0;
    while (leg < legs && legT(leg) >= 1) leg++;
    let pt = stopPoint(leg);
    if (leg < legs && legT(leg) > 0) {
      const at = inks[leg].getPointAtLength(lengths[leg] * legT(leg));
      pt = { x: at.x, y: at.y };
    }
    rider.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);

    if (p >= END) {
      mark(N, -1);
      // The boards below take over from here.
      letter(
        'Pick a destination',
        allVia,
        total,
        `Fundi i linjës · ${stops[N - 1].town}`,
        `<b class="ride-passed">${total}</b> / ${total} stops passed`,
      );
    } else if (arrived <= 0) {
      mark(0, -1);
      letter('All destinations', allVia, total, 'Scroll to ride the line', `<b class="ride-passed">0</b> / ${total} stops passed`);
    } else {
      const i = arrived - 1;
      const s = stops[i];
      mark(i, i);
      letter(
        s.name,
        s.via,
        s.count,
        `Ndalesa ${pad2(i + 1)} · ${s.town}`,
        `<b class="ride-passed">${passedBefore[i]}</b> / ${total} stops passed`,
      );
    }
  }

  function renderHeaded(h: Headed) {
    drawLegs(() => 1);
    mark(N, -1, h.lit);
    letter(
      h.dest,
      h.via,
      h.count,
      h.searching ? 'Searching the line' : 'Your route',
      `<b class="ride-passed">${h.count}</b> / ${total} stops`,
      h.searching,
    );
  }

  // ── Scroll ──
  const isPinned = () => getComputedStyle(pin).position === 'sticky';
  function target() {
    if (!isPinned()) return 1; // a screen too short to pin on gets the finished line
    const rect = ride.getBoundingClientRect();
    const padBottom = parseFloat(getComputedStyle(ride).paddingBottom) || 0;
    const travel = rect.height - padBottom - pin.offsetHeight;
    return clamp(-rect.top / Math.max(1, travel));
  }

  onFrame((dt) => {
    if (headed) return false;
    const rect = ride.getBoundingClientRect();
    if (rect.bottom < 0 && shown >= 1) return false;
    const goal = target();
    if (shown < 0 || reduceMotion.matches) shown = goal;
    else {
      const k = 1 - Math.pow(1 - SMOOTH, dt / 16.7);
      shown += (goal - shown) * k;
      if (Math.abs(goal - shown) < 0.0004) shown = goal;
    }
    render(shown);
    return shown !== goal;
  });

  jump.addEventListener('click', (e) => {
    const routes = document.querySelector<HTMLElement>('#routes');
    if (!routes) return;
    e.preventDefault();
    // Land on the boards just above the list, so every destination is in view.
    const station = document.querySelector<HTMLElement>('.station') ?? routes;
    const top = station.getBoundingClientRect().top + scrollY - 16;
    scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    routes.focus({ preventScroll: true });
  });

  return {
    /** Hand the board to a search or filter (or back to the ride with null). */
    setHeaded(h: Headed | null) {
      const was = !!headed;
      headed = h;
      // Fold first, so the line's change happens with the hand-over transition on.
      if (was !== !!h) collapse(!!h);
      if (h) {
        renderHeaded(h);
        jumpText.textContent = h.count ? `Show ${h.count} ${plural(h.count)}` : 'Nothing on the line yet';
      } else {
        jumpText.textContent = 'Jump to the list';
        marked = '';
        shown = -1;
      }
      wake();
    },
  };

  // Headed, the ride steps aside: the header shrinks to one screen so results
  // sit right under it. Keep whatever the visitor is looking at where it is.
  function collapse(on: boolean) {
    const anchor = ride.nextElementSibling as HTMLElement | null;
    const pinned = isPinned();
    const travel = ride.offsetHeight - pin.offsetHeight;
    const insideRide = pinned && scrollY > 0 && scrollY < travel;
    const before = anchor?.getBoundingClientRect().top ?? 0;
    ride.classList.toggle('is-headed', on);
    if (insideRide && on) {
      // The pinned screen looks the same at the top of the page; go there.
      scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (scrollY <= 0 || !anchor) return;
    const after = anchor.getBoundingClientRect().top;
    if (after !== before) scrollBy({ top: after - before, behavior: 'auto' });
  }
}
