/**
 * Brand motion (design system): the three logo dots, one shared clock for the header logo, the page loader and the
 * favicon.
 *
 * - At rest the dots sit still in a triangle; nothing runs.
 * - While the app is busy (API request, transfer), they play choreographies one after another: rotate, merge and
 *   split, bounce, drift. Every choreography starts and ends exactly on the rest triangle, and the whole motion is
 *   multiplied by a weight eased 0 ↔ 1, so starting, chaining and stopping are always smooth — never a cut.
 * - Positions are in "dot units" (1 = dot radius × 2); renderers scale them. The gooey filter does the melting.
 * - Reduced motion: never animates.
 */

export interface Dot { x: number; y: number; scale: number }

/** Rest triangle: one dot on top, two below (centre of mass at 0,0). */
export const REST: readonly Dot[] = [
  { x: 0, y: -0.62, scale: 1 },
  { x: -0.68, y: 0.42, scale: 1 },
  { x: 0.68, y: 0.42, scale: 1 },
];

type Choreography = (t: number, index: number, rest: Dot) => Dot;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const bell = (t: number) => Math.sin(Math.PI * t) ** 2;

const CHOREOGRAPHIES: Array<{ duration: number; at: Choreography }> = [
  // Rotate one full turn around the centre.
  { duration: 2200, at: (t, _i, rest) => {
    const angle = ease(t) * Math.PI * 2;
    return { x: rest.x * Math.cos(angle) - rest.y * Math.sin(angle), y: rest.x * Math.sin(angle) + rest.y * Math.cos(angle), scale: 1 };
  } },
  // Merge into one drop, then split back.
  { duration: 2000, at: (t, _i, rest) => {
    const k = bell(t);
    return { x: rest.x * (1 - k), y: rest.y * (1 - k), scale: 1 + 0.55 * k };
  } },
  // Waiting bounce, one dot after the other.
  { duration: 1800, at: (t, i, rest) => {
    const local = t * 2 - i * 0.18;
    const hop = local > 0 && local < 1 ? Math.sin(Math.PI * local) : 0;
    return { x: rest.x, y: rest.y - 0.55 * hop * Math.sin(Math.PI * t), scale: 1 + 0.12 * hop };
  } },
  // Free drift: each dot wanders on its own curve and comes home.
  { duration: 2600, at: (t, i, rest) => {
    const k = bell(t);
    const phase = i * 2.1;
    return {
      x: rest.x + k * 0.7 * Math.sin(Math.PI * 2 * t + phase),
      y: rest.y + k * 0.55 * Math.cos(Math.PI * 3 * t + phase),
      scale: 1 + 0.1 * k * Math.sin(Math.PI * 4 * t + phase),
    };
  } },
];

type Listener = (dots: Dot[]) => void;
const listeners = new Set<Listener>();
let busyCount = 0;
let weight = 0;
let sequence = 0;
let sequenceStart = 0;
let frame = 0;
let lastTime = 0;
let busySince = 0;

const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function compute(now: number): Dot[] {
  const current = CHOREOGRAPHIES[sequence]!;
  const t = Math.min(1, (now - sequenceStart) / current.duration);
  const w = ease(weight);
  return REST.map((rest, index) => {
    const moved = current.at(t, index, rest);
    return { x: rest.x + (moved.x - rest.x) * w, y: rest.y + (moved.y - rest.y) * w, scale: 1 + (moved.scale - 1) * w };
  });
}

function tick(now: number) {
  frame = 0;
  const delta = lastTime ? Math.min(200, now - lastTime) : 16;
  lastTime = now;
  const wanted = busyCount > 0 ? 1 : 0;
  // Fade in over ~0.5 s, fade out over ~0.7 s.
  weight = wanted > weight ? Math.min(1, weight + delta / 500) : Math.max(0, weight - delta / 700);
  const current = CHOREOGRAPHIES[sequence]!;
  if (now - sequenceStart >= current.duration) {
    // A choreography ends on the rest triangle: chaining the next one is seamless.
    sequence = (sequence + 1) % CHOREOGRAPHIES.length;
    sequenceStart = now;
  }
  const dots = compute(now);
  listeners.forEach((listener) => listener(dots));
  if (weight > 0 || wanted) frame = requestAnimationFrame(tick);
  else { lastTime = 0; listeners.forEach((listener) => listener([...REST])); }
}

function wake() {
  if (frame || reducedMotion()) return;
  if (weight === 0) sequenceStart = performance.now();
  frame = requestAnimationFrame(tick);
}

/** Subscribes a renderer; it receives the rest triangle immediately. */
export function subscribeBrandMotion(listener: Listener) {
  listeners.add(listener);
  listener([...REST]);
  return () => { listeners.delete(listener); };
}

/**
 * Marks the app busy (returns the function that ends it). A short delay avoids twitching on instant requests,
 * and a minimum duration avoids a hiccup when a request ends right after the motion started.
 */
export function beginBrandBusy(): () => void {
  let ended = false;
  let counted = false;
  const start = window.setTimeout(() => {
    counted = true;
    if (busyCount === 0) busySince = performance.now();
    busyCount += 1;
    wake();
  }, 180);
  return () => {
    if (ended) return;
    ended = true;
    window.clearTimeout(start);
    if (!counted) return;
    const remaining = Math.max(0, 900 - (performance.now() - busySince));
    window.setTimeout(() => { busyCount = Math.max(0, busyCount - 1); wake(); }, remaining);
  };
}

/** A short choreography on demand (logo hover). */
export function pulseBrandMotion() {
  if (busyCount > 0) return;
  busyCount += 1;
  busySince = performance.now();
  wake();
  window.setTimeout(() => { busyCount = Math.max(0, busyCount - 1); wake(); }, 1400);
}
