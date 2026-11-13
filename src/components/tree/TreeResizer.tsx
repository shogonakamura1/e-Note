/** ツリーとページの境目。ドラッグか左右キーでツリー幅を変える（幅は localStorage に覚える）。 */
import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

export interface TreeResizerProps {
  width: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
  onCommit: (width: number) => void;
}

const KEY_STEP = 20;

export function TreeResizer({ width, min, max, onChange, onCommit }: TreeResizerProps) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const clamp = (w: number) => Math.min(max, Math.max(min, w));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    onChange(clamp(start.current.width + event.clientX - start.current.x));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const next = clamp(start.current.width + event.clientX - start.current.x);
    start.current = null;
    onCommit(next);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = clamp(width + (event.key === "ArrowRight" ? KEY_STEP : -KEY_STEP));
    onChange(next);
    onCommit(next);
  };

  return (
    <div
      className="tree-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="ツリーの幅"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    />
  );
}
