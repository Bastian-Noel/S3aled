/**
 * Favicon (design system): the logo's three dots in a triangle, redrawn from the shared brand clock
 * (design/brand-motion.ts) — still at rest, animated only while the app loads. A progress ring is added during a
 * transfer. Melting is done like the CSS gooey filter: blur, then a sharp alpha threshold.
 * Only used when the brand has no favicon of its own.
 */
import { REST, subscribeBrandMotion, type Dot } from "./brand-motion";

let link: HTMLLinkElement | null = null;
let unsubscribe: (() => void) | null = null;
let progress: number | null = null;
let last: Dot[] = [...REST];

const SIZE = 64;
const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
const scratch = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (canvas && scratch) { canvas.width = scratch.width = SIZE; canvas.height = scratch.height = SIZE; }

function color(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function draw(dots: Dot[]) {
  last = dots;
  if (!canvas || !scratch || !link) return;
  const out = canvas.getContext("2d");
  const goo = scratch.getContext("2d", { willReadFrequently: true });
  if (!out || !goo) return;
  const colors = [color("--accent", "#5b6f9a"), color("--sage", "#7f9a7a"), color("--rose", "#c98f8f")];
  const ring = progress !== null;
  const unit = ring ? 11 : 15;
  const radius = ring ? 6 : 8.5;
  goo.clearRect(0, 0, SIZE, SIZE);
  goo.filter = "blur(3px)";
  dots.forEach((dot, index) => {
    goo.fillStyle = colors[index]!;
    goo.beginPath();
    goo.arc(SIZE / 2 + dot.x * unit, SIZE / 2 + 2 + dot.y * unit, radius * dot.scale, 0, Math.PI * 2);
    goo.fill();
  });
  goo.filter = "none";
  const image = goo.getImageData(0, 0, SIZE, SIZE);
  for (let index = 3; index < image.data.length; index += 4) image.data[index] = image.data[index]! > 120 ? 255 : 0;
  out.clearRect(0, 0, SIZE, SIZE);
  if (ring) {
    out.lineWidth = 6;
    out.lineCap = "round";
    out.strokeStyle = color("--line", "#ddd");
    out.beginPath(); out.arc(SIZE / 2, SIZE / 2, 28, 0, Math.PI * 2); out.stroke();
    out.strokeStyle = color("--positive", "#4f7a55");
    out.beginPath(); out.arc(SIZE / 2, SIZE / 2, 28, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.min(100, progress!)) / 100); out.stroke();
  }
  goo.putImageData(image, 0, 0);
  out.drawImage(scratch, 0, 0);
  link.href = canvas.toDataURL("image/png");
}

/** Takes over the tab icon (call when the brand has no favicon of its own). */
export function startAnimatedFavicon() {
  if (unsubscribe || !canvas) return;
  link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.append(link); }
  link.type = "image/png";
  unsubscribe = subscribeBrandMotion(draw);
}

export function stopAnimatedFavicon() {
  unsubscribe?.();
  unsubscribe = null;
}

/** Shows a progress ring in the tab icon (null to remove it). */
export function setFaviconProgress(percent: number | null) {
  const next = percent === null ? null : Math.max(0, Math.min(100, Math.round(percent)));
  if (next === progress) return;
  progress = next;
  if (unsubscribe) draw(last);
}
