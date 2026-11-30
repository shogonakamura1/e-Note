/**
 * Claude のパネルの左端のつまみ。ドラッグで幅を変える（左へ引くと広がる）。
 * キーボード：フォーカスして ← で広げる・→ で狭める（Shift で大きく）。ダブルクリックで元の幅に戻す。
 * 幅はドラッグの途中は覚えず、指を離したときに覚える（次に開いたときも同じ幅）。
 */
import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import {
  CANVAS_MIN_W,
  CLAUDE_PANEL_DEFAULT_W,
  CLAUDE_PANEL_MIN_W,
  setPanelWidth,
  useClaudeStore,
} from "../../state/claudeStore";

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

export function PanelResizer() {
  const width = useClaudeStore((s) => s.panelWidth);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start === null) return;
    setPanelWidth(start.startWidth + (start.startX - event.clientX), false);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setPanelWidth(useClaudeStore.getState().panelWidth, true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    if (event.key === "ArrowLeft") setPanelWidth(width + step, true);
    else if (event.key === "ArrowRight") setPanelWidth(width - step, true);
    else if (event.key === "Home") setPanelWidth(CLAUDE_PANEL_DEFAULT_W, true);
    else return;
    event.preventDefault();
  };

  return (
    <div
      className="claude-panel__resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Claude のパネルの幅（← で広げる・→ で狭める）"
      aria-valuenow={width}
      aria-valuemin={CLAUDE_PANEL_MIN_W}
      aria-valuemax={Math.max(CLAUDE_PANEL_MIN_W, window.innerWidth - CANVAS_MIN_W)}
      tabIndex={0}
      title="ドラッグで幅を変える（ダブルクリックで元の幅）"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => setPanelWidth(CLAUDE_PANEL_DEFAULT_W, true)}
      onKeyDown={onKeyDown}
    />
  );
}
