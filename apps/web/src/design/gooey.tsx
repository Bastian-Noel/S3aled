/**
 * Gooey motion primitives of the design system (see docs/project/design.md).
 *
 * One SVG filter (#ds-goo) is mounted once at the root. It blurs a layer then sharpens its alpha, so shapes
 * that touch melt into each other like liquid. Rules that keep it cheap and readable:
 * - the filter is only ever applied to a decorative background layer, never to text or to an ancestor of a
 *   `position: fixed` element;
 * - motion is done with transforms (plus the pill's size), with no permanent animation loop;
 * - `prefers-reduced-motion` removes the trailing blobs and the transitions.
 */
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { pulseBrandMotion, subscribeBrandMotion } from "./brand-motion";

/** Mount once (App root). Invisible; only provides the filter. */
export function GooeyDefs() {
  return (
    <svg aria-hidden="true" className="ds-goo-defs" focusable="false" height="0" width="0">
      <defs>
        <filter id="ds-goo">
          <feGaussianBlur in="SourceGraphic" result="blur" stdDeviation="5" />
          <feColorMatrix in="blur" mode="matrix" result="goo" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
        {/* Small shapes (logo dots, switch knob): less blur so they survive the alpha threshold. */}
        <filter id="ds-goo-sm">
          <feGaussianBlur in="SourceGraphic" result="blur" stdDeviation="2" />
          <feColorMatrix in="blur" mode="matrix" result="goo" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 16 -6" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>
    </svg>
  );
}

/**
 * Floating pill that slides (and stretches like a drop) behind the selected item of a choice group.
 * Put it as the first child of the group container; the selected child must carry the `selected` class.
 * `watch` must change whenever the selection changes. The pill follows x, y, width and height, so it also
 * works when the items wrap onto several lines (ResizeObserver).
 * An optional `data-tone` on the selected child ("positive" | "warning" | "danger" | "accent" | "ink") picks
 * the pill colour.
 */
export function GooeyPill(props: { watch: unknown; variant?: "chip" | "card" }) {
  const layer = useRef<HTMLSpanElement>(null);
  const firstPlacement = useRef(true);
  useLayoutEffect(() => {
    const element = layer.current;
    const group = element?.parentElement;
    if (!element || !group) return;
    group.classList.add("ds-has-pill");
    const place = () => {
      const selected = group.querySelector<HTMLElement>(":scope > .selected");
      if (!selected) {
        element.style.opacity = "0";
        return;
      }
      element.style.setProperty("--pill-x", `${selected.offsetLeft}px`);
      element.style.setProperty("--pill-y", `${selected.offsetTop}px`);
      element.style.setProperty("--pill-w", `${selected.offsetWidth}px`);
      element.style.setProperty("--pill-h", `${selected.offsetHeight}px`);
      element.dataset.tone = selected.dataset.tone ?? "";
      element.style.opacity = "1";
      // No slide on the very first placement: the pill simply appears under the default choice.
      if (firstPlacement.current) {
        element.classList.add("no-motion");
        firstPlacement.current = false;
        requestAnimationFrame(() => requestAnimationFrame(() => element.classList.remove("no-motion")));
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(group);
    return () => observer.disconnect();
  }, [props.watch]);
  return (
    <span aria-hidden="true" className={`ds-pill-layer ${props.variant === "card" ? "is-card" : ""}`} ref={layer}>
      <i className="ds-pill" />
      <i className="ds-pill-trail" />
    </span>
  );
}

/**
 * The logo: three dots in a triangle, still at rest; they move (rotate, merge, bounce, drift) only while the app is
 * loading, driven by the shared brand clock (design/brand-motion.ts). Hover plays one short choreography.
 */
export function GooeyBrandMark(props: { style?: CSSProperties; size?: number }) {
  const host = useRef<HTMLSpanElement>(null);
  const unit = props.size ?? 11;
  useLayoutEffect(() => {
    const dots = Array.from(host.current?.querySelectorAll<HTMLElement>("i") ?? []);
    return subscribeBrandMotion((positions) => {
      positions.forEach((dot, index) => {
        const element = dots[index];
        if (element) element.style.transform = `translate(${(dot.x * unit).toFixed(2)}px, ${(dot.y * unit).toFixed(2)}px) scale(${dot.scale.toFixed(3)})`;
      });
    });
  }, [unit]);
  return (
    <span
      aria-hidden="true"
      className="brand-mark ds-goo-brand"
      onPointerEnter={pulseBrandMotion}
      ref={host}
      style={{ ...(props.style ?? {}), "--dot-size": `${Math.round(unit * 0.82)}px` } as CSSProperties}
    >
      <i />
      <i />
      <i />
    </span>
  );
}
