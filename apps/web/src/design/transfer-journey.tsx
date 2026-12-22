/**
 * Shared transfer illustration (design system): the user's own device on one side, the storage server on the
 * other, files flying along an arc between them — to the server for an upload, back to the device for a download.
 * Drawn as one SVG; files move with SMIL <animateMotion> along the arc. The speed follows the measured throughput.
 * Everything holds still while paused (reconnecting) and with reduced motion.
 */
import { useEffect, useState } from "react";

export type DeviceKind = "phone" | "tablet" | "desktop";

/** Best guess of the device the user is on, to draw "their" machine. */
export function detectDevice(): DeviceKind {
  const ua = navigator.userAgent;
  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua))) return "phone";
  if (/iPad/.test(ua) || touchMac || /Android/.test(ua) || /Tablet/.test(ua)) return "tablet";
  if (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600) return "phone";
  return "desktop";
}

const ARC = "M 88 78 C 140 14, 220 14, 272 78";
const DOTS = ["var(--accent)", "var(--sage, #7f9a7a)", "var(--rose, #c98f8f)"];

/**
 * The three brand dots travel along the arc. In the gooey layer they detach from a blob on the sending side and
 * merge into a blob on the receiving side, so the motion reads as the logo flowing between the two pads.
 */
export function TransferScene(props: { direction: "up" | "down"; speed: number; paused?: boolean; done?: boolean }) {
  const [device] = useState(detectDevice);
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  // ~1.1 s per dot at 50 MB/s and above, 3 s when slow. Rounded so small speed changes do not restart the motion.
  const mbps = props.speed / 1_000_000;
  const duration = Math.round(Math.max(1.1, Math.min(3, 3 - Math.log10(1 + mbps) * 1.1)) * 2) / 2;
  const moving = !props.paused && !props.done && !reduced;
  const keyPoints = props.direction === "up" ? "0;1" : "1;0";
  const from = props.direction === "up" ? { x: 88, y: 78 } : { x: 272, y: 78 };
  const to = props.direction === "up" ? { x: 272, y: 78 } : { x: 88, y: 78 };
  return (
    <svg
      aria-hidden="true"
      className={`transfer-scene ${props.paused ? "is-paused" : ""} ${props.done ? "is-done" : ""} is-${props.direction}`}
      viewBox="0 0 360 140"
    >
      <path className="scene-arc" d={ARC} id="scene-arc-path" />
      <g className="scene-pad scene-pad-device" transform="translate(60 92)">
        <circle className="scene-pad-disc" r="38" />
        <g className="scene-glyph"><DeviceShape kind={device} /></g>
      </g>
      <g className="scene-pad scene-pad-server" transform="translate(300 92)">
        <circle className="scene-pad-disc" r="38" />
        <g className="scene-glyph">
          {props.done ? (
            <path className="scene-check" d="M -11 0 l 7 7 l 15 -15" />
          ) : (
            <>
              <rect height="13" rx="4" width="34" x="-17" y="-20" />
              <rect height="13" rx="4" width="34" x="-17" y="-3" />
              <circle className="scene-led led-0" cx="9" cy="-13.5" r="1.8" />
              <circle className="scene-led led-1" cx="9" cy="3.5" r="1.8" />
              <path d="M -10 17 h 20" />
            </>
          )}
        </g>
      </g>
      {/* Gooey layer: source and target blobs + travelling dots. */}
      <g className="scene-flow" filter="url(#ds-goo-sm)">
        <circle className="scene-blob scene-blob-from" cx={from.x} cy={from.y} r={moving ? 6 : 0} />
        <circle className="scene-blob scene-blob-to" cx={to.x} cy={to.y} r={moving ? 7 : 0} />
        {moving &&
          DOTS.map((fill, index) => (
            <circle className="scene-dot" fill={fill} key={`${index}-${duration}`} r="5.5">
              <animateMotion
                begin={`${(-index * duration) / 3}s`}
                calcMode="spline"
                dur={`${duration}s`}
                keyPoints={keyPoints}
                keySplines="0.5 0 0.5 1"
                keyTimes="0;1"
                repeatCount="indefinite"
              >
                <mpath href="#scene-arc-path" />
              </animateMotion>
              <animate
                attributeName="r"
                begin={`${(-index * duration) / 3}s`}
                calcMode="spline"
                dur={`${duration}s`}
                keySplines="0.4 0 0.6 1;0.4 0 0.6 1"
                keyTimes="0;0.5;1"
                repeatCount="indefinite"
                values="3;6;3"
              />
            </circle>
          ))}
      </g>
    </svg>
  );
}

/** Line glyphs in the icon-set style (1.6 stroke, round joins), centred on 0,0. */
function DeviceShape({ kind }: { kind: DeviceKind }) {
  if (kind === "phone")
    return (
      <>
        <rect height="38" rx="6" width="22" x="-11" y="-19" />
        <path d="M -3 13 h 6" />
      </>
    );
  if (kind === "tablet")
    return (
      <>
        <rect height="36" rx="5" width="30" x="-15" y="-18" />
        <path d="M -3 12.5 h 6" />
      </>
    );
  return (
    <>
      <rect height="24" rx="4" width="38" x="-19" y="-18" />
      <path d="M -6 13 h 12" />
      <path d="M 0 6 v 7" />
    </>
  );
}
