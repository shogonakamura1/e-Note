/**
 * ツリー表示用に React Flow のノードとエッジを組み立てる。位置は src/lib/tree の layoutTree、
 * 変更キーは src/lib/configDiff の diffConfigs（useProjectDerived 経由）をそのまま使う。
 */
import type { Edge, Node } from "@xyflow/react";
import type { ConfigDiffResult } from "../../lib/configDiff";
import { layoutTree, type TreeModel, type TreeNode } from "../../lib/tree";

export const ROW_HEIGHT = 62;
export const CARD_HEIGHT = 52;
export const INDENT = 26;
/** 一番左のカードの左端。エッジのラベル（Δ）を置く余白。 */
export const LEFT_GUTTER = 30;
const RIGHT_GUTTER = 0;
const MIN_CARD_WIDTH = 150;

export interface TreeCardData extends Record<string, unknown> {
  treeNode: TreeNode;
  diff: ConfigDiffResult | null;
  selected: boolean;
}

export interface TreeEdgeData extends Record<string, unknown> {
  count: number | null;
  /** 変更 2 キー以上で理由が無い（注意色）。 */
  caution: boolean;
}

export type TreeCardNode = Node<TreeCardData, "card">;
export type TreeEdgeType = Edge<TreeEdgeData, "branch">;

export function buildFlow(
  tree: TreeModel,
  diffs: ReadonlyMap<string, ConfigDiffResult | null>,
  selectedId: string | null,
  paneWidth: number,
): { nodes: TreeCardNode[]; edges: TreeEdgeType[] } {
  const positions = layoutTree(tree, { rowHeight: ROW_HEIGHT, indent: INDENT });
  const nodes: TreeCardNode[] = tree.order.flatMap((id) => {
    const treeNode = tree.byId.get(id);
    const pos = positions.get(id);
    if (!treeNode || !pos) return [];
    const width = Math.max(MIN_CARD_WIDTH, paneWidth - LEFT_GUTTER - RIGHT_GUTTER - pos.x);
    return [
      {
        id,
        type: "card" as const,
        position: { x: pos.x + LEFT_GUTTER, y: pos.y + 14 },
        width,
        height: CARD_HEIGHT,
        draggable: false,
        connectable: false,
        selectable: false,
        focusable: false,
        data: { treeNode, diff: diffs.get(id) ?? null, selected: id === selectedId },
      },
    ];
  });
  const edges: TreeEdgeType[] = tree.order.flatMap((id) => {
    const treeNode = tree.byId.get(id);
    if (!treeNode || treeNode.parentId === null) return [];
    const diff = diffs.get(id) ?? null;
    const reasonMissing = (treeNode.node.meta.diffOverrideReason ?? "").trim() === "";
    return [
      {
        id: `${treeNode.parentId}->${id}`,
        source: treeNode.parentId,
        target: id,
        type: "branch" as const,
        selectable: false,
        focusable: false,
        data: { count: diff ? diff.countedChangeCount : null, caution: Boolean(diff?.needsControlReason && reasonMissing) },
      },
    ];
  });
  return { nodes, edges };
}
