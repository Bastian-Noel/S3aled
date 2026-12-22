import { t } from "../i18n";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { UploadProgress } from "../upload-api";
import { formatSize } from "../upload-model";

const HEIGHT = 190;
const PAD = { left: 70, right: 14, top: 14, bottom: 26 };

/** Throughput over the whole transfer. Drawn at its real size, so labels stay readable on a phone. */
export function SpeedChart({ progress, direction }: { progress: UploadProgress | null; direction: "up" | "down" }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [pointed, setPointed] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(240, element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const samples = progress?.samples ?? [];
  const start = samples[0]?.timestamp ?? 0;
  const seconds = samples.length > 1 ? (samples.at(-1)!.timestamp - start) / 1000 : 0;
  const average = progress?.averageBytesPerSecond ?? 0;
  const top = niceTop(Math.max(average, ...samples.map((sample) => sample.bytesPerSecond)));
  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (timestamp: number) => PAD.left + (seconds > 0 ? (timestamp - start) / 1000 / seconds : 0) * innerWidth;
  const y = (rate: number) => PAD.top + innerHeight * (1 - Math.min(1, rate / top));
  const points = samples.map((sample) => [x(sample.timestamp), y(sample.bytesPerSecond)] as const);
  const line = smoothPath(points);
  const floor = PAD.top + innerHeight;
  const shown = pointed === null ? null : samples[pointed] ?? null;
  const point = (event: PointerEvent<SVGSVGElement>) => {
    if (samples.length < 2) return;
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setPointed(points.reduce((best, [left], index) => (Math.abs(left - at) < Math.abs(points[best]![0] - at) ? index : best), 0));
  };
  const now = samples.at(-1)?.bytesPerSecond ?? 0;
  return (
    <div className="rate-chart" ref={box}>
      <p className="rate-chart-head">
        <b>{t("Débit")}</b>
        <span>{shown ? t("{bytesPerSecond} à {timestamp}", { bytesPerSecond: rate(shown.bytesPerSecond), timestamp: duration((shown.timestamp - start) / 1000) }) : ""}</span>
      </p>
      {samples.length < 2 ? <p className="rate-chart-empty">{t("La courbe apparaît dès que l’envoi des données commence.")}</p> : (
        <svg
          aria-label={direction === "up" ? t("Débit de l’envoi : {average} en moyenne sur {seconds}", { average: rate(average), seconds: duration(seconds) }) : t("Débit du téléchargement : {average} en moyenne sur {seconds}", { average: rate(average), seconds: duration(seconds) })}
          height={HEIGHT}
          onPointerDown={point}
          onPointerLeave={() => setPointed(null)}
          onPointerMove={point}
          role="img"
          width={width}
        >
          <defs>
            <linearGradient id="rate-chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopOpacity=".32" /><stop offset="1" stopOpacity=".02" /></linearGradient>
          </defs>
          {[0, 0.5, 1].map((part) => (
            <g className="rate-chart-axis" key={part}>
              <line x1={PAD.left} x2={PAD.left + innerWidth} y1={y(top * part)} y2={y(top * part)} />
              <text textAnchor="end" x={PAD.left - 10} y={y(top * part) + 4}>{part ? rate(top * part) : "0"}</text>
            </g>
          ))}
          {[0, 0.5, 1].map((part) => (
            <text className="rate-chart-time" key={part} textAnchor={part === 0 ? "start" : part === 1 ? "end" : "middle"} x={PAD.left + innerWidth * part} y={HEIGHT - 6}>{duration(seconds * part)}</text>
          ))}
          <path className="rate-chart-area" d={`${line} L ${points.at(-1)![0]} ${floor} L ${points[0]![0]} ${floor} Z`} />
          <path className="rate-chart-line" d={line} />
          {average > 0 && <line className="rate-chart-average" x1={PAD.left} x2={PAD.left + innerWidth} y1={y(average)} y2={y(average)} />}
          {shown && <line className="rate-chart-cross" x1={x(shown.timestamp)} x2={x(shown.timestamp)} y1={PAD.top} y2={floor} />}
          <circle className="rate-chart-dot" cx={shown ? x(shown.timestamp) : points.at(-1)![0]} cy={y(shown?.bytesPerSecond ?? now)} r="5" />
        </svg>
      )}
      {average > 0 && samples.length > 1 && <p className="rate-chart-key"><i />{t("Moyenne {average}", { average: rate(average) })}<span>{t("Maximum {maximumBytesPerSecond}", { maximumBytesPerSecond: rate(progress?.maximumBytesPerSecond ?? 0) })}</span></p>}
    </div>
  );
}

/** The next round value above the highest speed: a short multiple of a power of ten, in the unit it is shown in. */
function niceTop(peak: number): number {
  const value = Math.max(peak * 1.08, 1024);
  const unit = 1024 ** Math.floor(Math.log(value) / Math.log(1024));
  const power = 10 ** Math.floor(Math.log10(value / unit));
  return ([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((step) => step * power * unit >= value) ?? 10) * power * unit;
}

/** Rounded corners without ever going above or below the measures. */
function smoothPath(points: ReadonlyArray<readonly [number, number]>): string {
  return points.map(([left, height], index) => {
    if (!index) return `M ${left.toFixed(1)} ${height.toFixed(1)}`;
    const [beforeLeft, beforeHeight] = points[index - 1]!;
    const middle = ((beforeLeft + left) / 2).toFixed(1);
    return `C ${middle} ${beforeHeight.toFixed(1)}, ${middle} ${height.toFixed(1)}, ${left.toFixed(1)} ${height.toFixed(1)}`;
  }).join(" ");
}

const rate = (value: number) => `${formatSize(Math.round(value))}/s`;
function duration(value: number): string {
  const seconds = Math.round(value);
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return seconds % 60 ? t("{seconds} min {value}", { seconds: Math.floor(seconds / 60), value: String(seconds % 60).padStart(2, "0") }) : t("{seconds} min", { seconds: Math.floor(seconds / 60) });
  return `${Math.floor(seconds / 3600)} h ${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}`;
}
