/**
 * カードを測り終えたら is-measuring を外す。rAF 1 本だけに頼らない：
 * ウィンドウが他のウィンドウの後ろにある（visibilityState が hidden）と rAF は保留されるので、
 * 見えるようになったとき（visibilitychange）と、保険のタイマー（隠れていても間引かれるだけで止まらない）でも外す。
 */
import { useEffect, useState } from "react";

export const SETTLE_FALLBACK_MS = 300;

export function useSettled(ready: boolean): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!ready || settled) return undefined;
    const settle = () => setSettled(true);
    const frame = requestAnimationFrame(settle);
    const timer = window.setTimeout(settle, SETTLE_FALLBACK_MS);
    const onVisible = () => {
      if (document.visibilityState !== "hidden") settle();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready, settled]);
  return settled;
}
