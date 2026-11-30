import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLE_FALLBACK_MS, useSettled } from "./useSettled";

describe("useSettled（測り終えたら is-measuring を外す）", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // ウィンドウが隠れているときのように、rAF が来ない
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("rAF が来なくても、保険のタイマーで settled になる", () => {
    const { result } = renderHook(({ ready }) => useSettled(ready), { initialProps: { ready: true } });
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(SETTLE_FALLBACK_MS + 10);
    });
    expect(result.current).toBe(true);
  });

  it("隠れていたウィンドウが見えるようになったら settled になる", () => {
    const { result } = renderHook(({ ready }) => useSettled(ready), { initialProps: { ready: true } });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(true);
  });

  it("測り終える前は settled にならない", () => {
    const { result } = renderHook(({ ready }) => useSettled(ready), { initialProps: { ready: false } });
    act(() => {
      vi.advanceTimersByTime(SETTLE_FALLBACK_MS * 3);
    });
    expect(result.current).toBe(false);
  });
});
