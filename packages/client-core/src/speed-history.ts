import type { TransferSpeedSample } from "./index.js";

/**
 * Throughput of a whole transfer, from its first byte to its last. The number of points stays bounded: when there are
 * too many, neighbours are merged, so a long transfer loses detail but never its beginning.
 */
export class SpeedHistory {
  private readonly points: Array<{ at: number; bytes: number }> = [];
  private readonly sources = new Map<string, { base: number; bytes: number }>();
  private latest: { at: number; bytes: number } | undefined;
  private total = 0;

  constructor(private stepMs = 250, private readonly limit = 240, private readonly clock: () => number = () => Date.now()) {}

  /** `bytes`: what this source has sent or received so far. Its first value is a starting point, so resumed parts are not counted as speed. */
  record(source: string, bytes: number, at = this.clock()): void {
    const known = this.sources.get(source);
    if (!known) this.sources.set(source, { base: bytes, bytes });
    else if (bytes > known.bytes) { this.total += bytes - known.bytes; known.bytes = bytes; }
    this.latest = { at, bytes: this.total };
    const last = this.points.at(-1);
    if (!last) { this.points.push(this.latest); return; }
    if (at - last.at < this.stepMs) return;
    this.points.push(this.latest);
    if (this.points.length <= this.limit) return;
    this.stepMs *= 2;
    const kept = this.points.filter((_, index) => index % 2 === 0 || index === this.points.length - 1);
    this.points.splice(0, this.points.length, ...kept);
  }

  samples(): TransferSpeedSample[] {
    const last = this.points.at(-1);
    const points = last && this.latest && this.latest.at - last.at >= this.stepMs / 2 ? [...this.points, this.latest] : this.points;
    if (points.length < 2) return [];
    const rates = points.slice(1).map((point, index) => (point.bytes - points[index]!.bytes) / Math.max(1, point.at - points[index]!.at) * 1000);
    // A short average: bytes are reported in bursts, which the eye would read as a speed that jumps.
    const smooth = rates.map((_, index) => { const near = rates.slice(Math.max(0, index - 1), index + 2); return near.reduce((sum, rate) => sum + rate, 0) / near.length; });
    return points.map((point, index) => ({ timestamp: point.at, transferredBytes: point.bytes, bytesPerSecond: smooth[Math.max(0, index - 1)]! }));
  }

  /** The figures shown beside the curve, taken from the same points. */
  summary(): { samples: TransferSpeedSample[]; averageBytesPerSecond: number; maximumBytesPerSecond: number; recentBytesPerSecond: number; elapsedSeconds: number } {
    const samples = this.samples();
    const first = this.points[0];
    const elapsedSeconds = first && this.latest ? (this.latest.at - first.at) / 1000 : 0;
    const recent = samples.slice(-8);
    return {
      samples,
      averageBytesPerSecond: elapsedSeconds > 0 ? this.total / elapsedSeconds : 0,
      maximumBytesPerSecond: samples.reduce((peak, sample) => Math.max(peak, sample.bytesPerSecond), 0),
      recentBytesPerSecond: recent.length ? recent.reduce((sum, sample) => sum + sample.bytesPerSecond, 0) / recent.length : 0,
      elapsedSeconds,
    };
  }
}
