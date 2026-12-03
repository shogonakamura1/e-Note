/**
 * 木の下に置く「新しい出発点」の枠（docs/architecture.md 6.4）。押すと親のない実験を作る。
 * 新しいデータが届いた・別の視点から始める、といったときの入口。カードと一緒に拡大縮小・移動する。
 */
import { ViewportPortal } from "@xyflow/react";
import type { TreePosition } from "../../lib/tree";
import { startCreateExperiment, useCreateFlowStore } from "../../state/createFlowStore";
import { NEW_ROOT_SLOT } from "./canvasModel";

export interface NewRootSlotProps {
  position: TreePosition;
}

export function NewRootSlot({ position }: NewRootSlotProps) {
  const preparing = useCreateFlowStore((s) => s.preparing);
  return (
    <ViewportPortal>
      <button
        type="button"
        className="new-root-slot nodrag nopan"
        style={{ transform: `translate(${position.x}px, ${position.y}px)`, width: NEW_ROOT_SLOT.width, height: NEW_ROOT_SLOT.height }}
        disabled={preparing}
        title="親を持たない実験を作る"
        onClick={() => void startCreateExperiment(null)}
      >
        <span className="new-root-slot__plus" aria-hidden="true">
          ＋
        </span>
        新しい出発点
      </button>
    </ViewportPortal>
  );
}
