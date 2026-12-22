import { describe, expect, it } from "vitest";
import { SpeedHistory } from "./speed-history.js";

describe("speed history", () => {
  it("keeps the beginning of a long transfer, with a bounded number of points", () => {
    const history = new SpeedHistory();
    for (let step = 0; step <= 36_000; step += 1) history.record("file", step * 1_000, 5_000 + step * 100);
    const { samples, averageBytesPerSecond, elapsedSeconds } = history.summary();
    expect(samples[0]!.timestamp).toBe(5_000);
    expect(samples.at(-1)!.timestamp).toBeGreaterThan(5_000 + 3_590_000);
    expect(samples.length).toBeLessThanOrEqual(242);
    expect(samples.every((sample) => Math.abs(sample.bytesPerSecond - 10_000) < 1)).toBe(true);
    expect(averageBytesPerSecond).toBe(10_000);
    expect(elapsedSeconds).toBe(3_600);
  });

  it("goes on from one file to the next, and ignores what an earlier attempt had sent", () => {
    const history = new SpeedHistory();
    history.record("a", 900_000, 0);
    history.record("a", 901_000, 1_000);
    history.record("b", 0, 1_100);
    history.record("b", 1_000, 2_000);
    expect(history.summary()).toMatchObject({ averageBytesPerSecond: 1_000, elapsedSeconds: 2 });
    expect(history.summary().maximumBytesPerSecond).toBeLessThan(1_200);
  });

  it("has nothing to draw before the second measure", () => {
    const history = new SpeedHistory();
    expect(history.samples()).toEqual([]);
    history.record("a", 10, 0);
    expect(history.summary()).toMatchObject({ samples: [], averageBytesPerSecond: 0, maximumBytesPerSecond: 0 });
  });
});
