/**
 * ツリーのキーボード操作：上下キーで行（フォーカス）を移す。Enter / Space はボタンの既定動作で選択。
 * フォーカスしたカードが見えるようにビューポートを動かす（React Flow はスクロールでなく transform で動くため）。
 */
import { useReactFlow } from "@xyflow/react";
import { useCallback } from "react";
import type { KeyboardEvent } from "react";
import { useProjectStore } from "../../state/projectStore";
import { deriveProject } from "../../hooks/useProjectDerived";
import { CARD_HEIGHT } from "./treeModel";

const EDGE_MARGIN = 24;

/** カードがペインの外にあれば、上下だけビューポートを動かす。 */
export function useEnsureVisible() {
  const flow = useReactFlow();
  return useCallback(
    (id: string) => {
      const node = flow.getNode(id);
      const pane = document.querySelector<HTMLElement>(".tree-pane .react-flow");
      if (!node || !pane) return;
      const { x, y, zoom } = flow.getViewport();
      const top = node.position.y * zoom + y;
      const bottom = top + CARD_HEIGHT * zoom;
      const height = pane.clientHeight;
      if (top < EDGE_MARGIN) void flow.setViewport({ x, y: y + (EDGE_MARGIN - top), zoom });
      else if (bottom > height - EDGE_MARGIN) void flow.setViewport({ x, y: y - (bottom - height + EDGE_MARGIN), zoom });
    },
    [flow],
  );
}

export function focusTreeCard(id: string): void {
  document.querySelector<HTMLButtonElement>(`[data-tree-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

export function useTreeKeyboard(id: string) {
  const ensureVisible = useEnsureVisible();
  return useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
      const snapshot = useProjectStore.getState().snapshot;
      if (!snapshot) return;
      const order = deriveProject(snapshot).tree.order;
      const i = order.indexOf(id);
      const next =
        event.key === "Home" ? 0 : event.key === "End" ? order.length - 1 : event.key === "ArrowDown" ? i + 1 : i - 1;
      const target = order[Math.min(Math.max(next, 0), order.length - 1)];
      if (!target || target === id) return;
      event.preventDefault();
      ensureVisible(target);
      focusTreeCard(target);
    },
    [id, ensureVisible],
  );
}
