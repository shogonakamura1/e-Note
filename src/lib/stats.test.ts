import { describe, expect, it } from "vitest";
import { formatMetric, summarizeRuns } from "./stats";
import { makeRun } from "./testFixtures";

describe("summarizeRuns", () => {
  it("computes mean and unbiased standard deviation", () => {
    const table = summarizeRuns([
      makeRun("seed0", { acc: 0.2 }),
      makeRun("seed1", { acc: 0.4 }),
      makeRun("seed2", { acc: 0.6 }),
    ]);
    const acc = table.summaries[0];
    expect(acc?.name).toBe("acc");
    expect(acc?.count).toBe(3);
    expect(acc?.mean).toBeCloseTo(0.4, 10);
    expect(acc?.std).toBeCloseTo(0.2, 10);
  });

  it("uses n-1 for two values", () => {
    const table = summarizeRuns([makeRun("a", { m: 1 }), makeRun("b", { m: 3 })]);
    expect(table.summaries[0]?.std).toBeCloseTo(Math.SQRT2, 10);
  });

  it("gives a null std for a single run", () => {
    const table = summarizeRuns([makeRun("seed0", { acc: 0.5 })]);
    expect(table.summaries[0]).toEqual({ name: "acc", mean: 0.5, std: null, count: 1 });
  });

  it("returns an empty table for no runs", () => {
    expect(summarizeRuns([])).toEqual({ metricNames: [], rows: [], summaries: [] });
  });

  it("lists metric names in first-seen order and nulls missing values", () => {
    const table = summarizeRuns([
      makeRun("seed0", { b: 1, a: 2 }),
      makeRun("seed1", { c: 3, a: 4 }),
    ]);
    expect(table.metricNames).toEqual(["b", "a", "c"]);
    expect(table.rows[0]?.values).toEqual({ b: 1, a: 2, c: null });
    expect(table.rows[1]?.values).toEqual({ b: null, a: 4, c: 3 });
    const summaries = Object.fromEntries(table.summaries.map((s) => [s.name, s]));
    expect(summaries["b"]?.count).toBe(1);
    expect(summaries["a"]?.mean).toBe(3);
    expect(summaries["c"]?.std).toBeNull();
  });

  it("marks runs without metrics as pending and excludes them from summaries", () => {
    const table = summarizeRuns([makeRun("seed0", { acc: 1 }), makeRun("seed1", null)]);
    expect(table.rows[1]).toEqual({ run: "seed1", values: { acc: null }, error: null, pending: true });
    expect(table.summaries[0]?.count).toBe(1);
  });

  it("keeps error runs visible with their message and not pending", () => {
    const table = summarizeRuns([makeRun("seed0", { acc: 1 }), makeRun("seed1", null, "壊れている")]);
    expect(table.rows[1]?.error).toBe("壊れている");
    expect(table.rows[1]?.pending).toBe(false);
    expect(table.rows[1]?.values).toEqual({ acc: null });
    expect(table.summaries[0]?.count).toBe(1);
  });

  it("reports null mean and std when no run has values", () => {
    const table = summarizeRuns([makeRun("seed0", null)]);
    expect(table.metricNames).toEqual([]);
    expect(table.summaries).toEqual([]);
    expect(table.rows).toHaveLength(1);
  });

  it("preserves run order", () => {
    const table = summarizeRuns([makeRun("seed1", { a: 1 }), makeRun("seed0", { a: 2 })]);
    expect(table.rows.map((r) => r.run)).toEqual(["seed1", "seed0"]);
  });
});

describe("formatMetric", () => {
  it.each([
    [0.58, "0.58"],
    [0.666666, "0.6667"],
    [312, "312"],
    [0.000012345, "0.00001235"],
    [0, "0"],
    [-0.5, "-0.5"],
    [1234.5678, "1234.57"],
    [0.1 + 0.2, "0.3"],
  ])("formats %s as %s", (value, expected) => {
    expect(formatMetric(value)).toBe(expected);
  });

  it("does not throw for non-finite values", () => {
    expect(formatMetric(Number.NaN)).toBe("NaN");
    expect(formatMetric(Number.POSITIVE_INFINITY)).toBe("Infinity");
  });
});
