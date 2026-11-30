import { describe, expect, it } from "vitest";
import { buildStripCharts, niceScale, overlapOffsets, toX } from "./resultChart";
import { makeRun } from "./testFixtures";

const self = [makeRun("seed0", { exact_match: 0.66, avg_tokens: 104 }), makeRun("seed1", { exact_match: 0.7, avg_tokens: 110 })];
const parent = [makeRun("seed0", { exact_match: 0.57, avg_tokens: 88 }), makeRun("seed1", { exact_match: 0.59, avg_tokens: 91 })];

describe("niceScale", () => {
  it("snaps the range outward to round ticks", () => {
    const scale = niceScale(0.55, 0.72);
    expect(scale.ticks).toEqual([0.55, 0.6, 0.65, 0.7, 0.75]);
    expect(scale.domain).toEqual([0.55, 0.75]);
  });

  it("uses whole numbers for counts", () => {
    expect(niceScale(86, 112).ticks).toEqual([80, 90, 100, 110, 120]);
  });

  it("opens up a range with no width so a single value still has room", () => {
    const scale = niceScale(0.5, 0.5);
    expect(scale.domain[0]).toBeLessThan(0.5);
    expect(scale.domain[1]).toBeGreaterThan(0.5);
    expect(niceScale(0, 0).domain[1]).toBeGreaterThan(0);
  });

  it("avoids floating-point noise in tick labels", () => {
    for (const tick of niceScale(0.1, 0.3).ticks) expect(String(tick).length).toBeLessThanOrEqual(4);
  });
});

describe("toX", () => {
  it("maps the domain onto the width", () => {
    expect(toX(0.55, [0.55, 0.75], 200)).toBe(0);
    expect(toX(0.75, [0.55, 0.75], 200)).toBeCloseTo(200, 10);
    expect(toX(0.65, [0.55, 0.75], 200)).toBeCloseTo(100, 10);
  });
});

describe("overlapOffsets", () => {
  it("leaves points that do not touch on the line", () => {
    expect(overlapOffsets([10, 40, 80], 8, 4, 20)).toEqual([0, 0, 0]);
  });

  it("moves touching points up and down alternately, further each time", () => {
    expect(overlapOffsets([50, 52, 50, 51], 8, 4, 20)).toEqual([0, -4, 4, -8]);
  });

  it("never pushes a point out of its own row, however many runs share a value", () => {
    const offsets = overlapOffsets(Array.from({ length: 12 }, () => 50), 8, 5, 10);
    for (const o of offsets) expect(Math.abs(o)).toBeLessThanOrEqual(10);
    expect(new Set(offsets).size).toBeGreaterThan(1);
  });
});

describe("tick labels", () => {
  it("show enough decimals to tell ticks apart on a very narrow range", () => {
    const labels = niceScale(1000.001, 1000.004).labels;
    expect(new Set(labels).size).toBe(labels.length);
    const small = niceScale(0.91234, 0.91236).labels;
    expect(new Set(small).size).toBe(small.length);
  });

  it("keep plain labels for ordinary ranges", () => {
    expect(niceScale(0.55, 0.72).labels).toEqual(["0.55", "0.60", "0.65", "0.70", "0.75"]);
    expect(niceScale(86, 112).labels).toEqual(["80", "90", "100", "110", "120"]);
    expect(niceScale(0, 10).labels).toEqual(["0.0", "2.5", "5.0", "7.5", "10.0"]);
  });
});

describe("buildStripCharts", () => {
  it("makes one chart per metric with the parent first and this node second", () => {
    const charts = buildStripCharts(self, "0002", { id: "0001", runs: parent });
    expect(charts.map((c) => c.metric)).toEqual(["exact_match", "avg_tokens"]);
    const [em] = charts;
    expect(em?.rows.map((r) => [r.nodeId, r.role])).toEqual([
      ["0001", "base"],
      ["0002", "self"],
    ]);
    expect(em?.rows[1]?.points).toEqual([
      { run: "seed0", value: 0.66 },
      { run: "seed1", value: 0.7 },
    ]);
    expect(em?.rows[1]?.mean).toBeCloseTo(0.68, 10);
    expect(em?.rows[1]?.count).toBe(2);
  });

  it("keeps every point and every mean ± std inside the axis", () => {
    for (const chart of buildStripCharts(self, "0002", { id: "0001", runs: parent })) {
      for (const row of chart.rows) {
        const lo = (row.mean ?? 0) - (row.std ?? 0);
        const hi = (row.mean ?? 0) + (row.std ?? 0);
        expect(chart.domain[0]).toBeLessThanOrEqual(Math.min(lo, ...row.points.map((p) => p.value)));
        expect(chart.domain[1]).toBeGreaterThanOrEqual(Math.max(hi, ...row.points.map((p) => p.value)));
      }
    }
  });

  it("shows only this node for a metric the parent does not have, and without a parent", () => {
    const charts = buildStripCharts([makeRun("seed0", { f1: 0.4 })], "0002", { id: "0001", runs: parent });
    expect(charts[0]?.rows.map((r) => r.role)).toEqual(["self"]);
    expect(buildStripCharts(self, "0001", null)[0]?.rows).toHaveLength(1);
  });

  it("leaves out runs that have not arrived or are broken", () => {
    const charts = buildStripCharts([makeRun("seed0", { acc: 0.5 }), makeRun("seed1", null), makeRun("seed2", null, "壊れている")], "0002", null);
    expect(charts[0]?.rows[0]?.points).toEqual([{ run: "seed0", value: 0.5 }]);
  });

  it("can build only the metric that is asked for", () => {
    expect(buildStripCharts(self, "0002", { id: "0001", runs: parent }, "avg_tokens").map((c) => c.metric)).toEqual([
      "avg_tokens",
    ]);
  });

  it("skips a metric whose spread does not fit in a number", () => {
    const huge = [makeRun("a", { x: 1e308 }), makeRun("b", { x: -1e308 })];
    expect(buildStripCharts(huge, "0002", null)).toEqual([]);
  });

  it("is empty when there is nothing to draw", () => {
    expect(buildStripCharts([], "0002", null)).toEqual([]);
    expect(buildStripCharts([makeRun("seed0", null)], "0002", null)).toEqual([]);
  });
});
