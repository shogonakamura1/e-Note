import { describe, expect, it } from "vitest";
import { MAX_ZOOM, clampViewport, treeBounds, viewLimits } from "./viewLimits";

const view = { width: 1000, height: 800 };

describe("treeBounds", () => {
  it("covers every card with its size", () => {
    const layout = new Map([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 400, y: 300 }],
    ]);
    const sizes: Record<string, { width: number; height: number }> = { a: { width: 300, height: 100 }, b: { width: 200, height: 150 } };
    expect(treeBounds(layout, (id) => sizes[id])).toEqual({ minX: 0, minY: 0, width: 600, height: 450 });
  });

  it("returns null for an empty tree", () => {
    expect(treeBounds(new Map(), () => ({ width: 1, height: 1 }))).toBeNull();
  });
});

describe("viewLimits", () => {
  it("lets a large tree zoom out until it fills about half of the screen", () => {
    // 幅で決まる：1000 / 4000 = 0.25 → その半分
    const limits = viewLimits({ minX: 0, minY: 0, width: 4000, height: 1000 }, view);
    expect(limits.minZoom).toBeCloseTo(0.125);
    expect(limits.maxZoom).toBe(MAX_ZOOM);
  });

  it("uses whichever side is tighter", () => {
    // 高さで決まる：800 / 3200 = 0.25 → その半分
    expect(viewLimits({ minX: 0, minY: 0, width: 500, height: 3200 }, view).minZoom).toBeCloseTo(0.125);
  });

  it("never needs to zoom out below actual size for a small tree", () => {
    expect(viewLimits({ minX: 0, minY: 0, width: 300, height: 200 }, view).minZoom).toBe(1);
  });

  it("keeps a floor for a huge tree", () => {
    expect(viewLimits({ minX: 0, minY: 0, width: 1_000_000, height: 100 }, view).minZoom).toBe(0.05);
  });

  it("limits panning to half a screen around the tree", () => {
    const limits = viewLimits({ minX: 100, minY: -50, width: 2000, height: 1000 }, view);
    expect(limits.translateExtent).toEqual([
      [100 - 500, -50 - 400],
      [2100 + 500, 950 + 400],
    ]);
  });

  it("keeps a small tree from drifting more than half its size", () => {
    const limits = viewLimits({ minX: 0, minY: 0, width: 600, height: 300 }, view);
    expect(limits.translateExtent).toEqual([
      [-300, -150],
      [900, 450],
    ]);
  });

  it("falls back to fixed limits before anything is measured", () => {
    const limits = viewLimits(null, view);
    expect(limits.minZoom).toBe(0.4);
    expect(limits.translateExtent[0][0]).toBe(-Infinity);
    expect(viewLimits({ minX: 0, minY: 0, width: 100, height: 100 }, { width: 0, height: 0 }).minZoom).toBe(0.4);
  });
});

describe("clampViewport", () => {
  const limits = viewLimits({ minX: 0, minY: 0, width: 4000, height: 1000 }, view);

  it("leaves a viewport that is already inside the limits alone", () => {
    const vp = { x: -100, y: -50, zoom: 1 };
    expect(clampViewport(vp, limits, view)).toEqual(vp);
  });

  it("raises a zoom below the minimum around the screen center", () => {
    const out = clampViewport({ x: 0, y: 0, zoom: 0.05 }, limits, view);
    expect(out.zoom).toBeCloseTo(limits.minZoom);
  });

  it("pulls the view back when it has wandered past the extent", () => {
    // 木の右端（x=4000）より、さらに半画面以上右を見ている
    const out = clampViewport({ x: -6000, y: 0, zoom: 1 }, limits, view);
    const visibleRight = (view.width - out.x) / out.zoom;
    expect(visibleRight).toBeCloseTo(4000 + 500);
  });

  it("centers the tree when the whole extent fits on screen", () => {
    const out = clampViewport({ x: 900, y: 0, zoom: limits.minZoom }, limits, view);
    const centerX = (view.width / 2 - out.x) / out.zoom;
    expect(centerX).toBeCloseTo(2000);
  });
});
