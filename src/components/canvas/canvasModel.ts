/**
 * キャンバスの React Flow のノードとエッジを組み立てる。位置は src/lib/tree の layoutCanvas、
 * 変更キー数は src/lib/configDiff の結果（useProjectDerived 経由）をそのまま使う。
 */
import type { Edge, Node } from "@xyflow/react";
import type { ConfigDiffResult } from "../../lib/configDiff";
import { layoutCanvas, type CardSize, type TreeModel, type TreePosition } from "../../lib/tree";
import type { MeasuredSize } from "./cardSizeStore";
import { treeBounds, type TreeRect } from "./viewLimits";

/** 閉じたカードの幅（固定）。 */
export const CLOSED_CARD_WIDTH = 288;
export const CLOSED_CARD_ESTIMATED_HEIGHT = 168;
/** 開いたカードの幅の上限。 */
export const OPEN_CARD_MAX_WIDTH = 880;
/** 開いたカードと画面の縁との余白。 */
export const VIEW_MARGIN = 24;
/** 列の間隔。カードの右端に半分はみ出す「＋」（直径 26px）とエッジのラベル（Δ）が収まる幅。 */
export const COLUMN_GAP = 88;
/** 「＋」の直径。 */
export const ADD_BUTTON_SIZE = 26;
export const ROW_GAP = 20;
export const ROOT_GAP = 44;
/** エッジをつなぐ高さ（カードの上端から。タイトルの行の高さ）。 */
export const HANDLE_TOP = 22;
/** 木の下に置く「新しい出発点」の枠の大きさ。 */
export const NEW_ROOT_SLOT: CardSize = { width: CLOSED_CARD_WIDTH, height: 52 };

/** 「新しい出発点」の枠の位置：木全体の下、ルートの列（新しく作ったルートが並ぶ所）。 */
export function newRootSlotPosition(tree: TreeRect): TreePosition {
  return { x: tree.minX, y: tree.minY + tree.height + ROOT_GAP };
}

/** カードと「新しい出発点」の枠を合わせた範囲（最初の表示と、拡大縮小・移動の範囲に使う）。 */
export function contentBounds(layout: ReadonlyMap<string, TreePosition>, sizeOf: (id: string) => CardSize): TreeRect | null {
  const tree = treeBounds(layout, sizeOf);
  if (tree === null) return null;
  const slot = newRootSlotPosition(tree);
  return {
    minX: tree.minX,
    minY: tree.minY,
    width: Math.max(tree.width, slot.x - tree.minX + NEW_ROOT_SLOT.width),
    height: slot.y - tree.minY + NEW_ROOT_SLOT.height,
  };
}

export interface CardData extends Record<string, unknown> {
  id: string;
  open: boolean;
}

export interface BranchData extends Record<string, unknown> {
  count: number | null;
  /** issue へのエッジ（点線・ラベルなし）。 */
  toIssue?: boolean;
  /** 変更 2 キー以上で理由が無い（注意色）。 */
  caution: boolean;
}

export type CardNode = Node<CardData, "card">;
export type BranchEdgeType = Edge<BranchData, "branch">;

export interface ViewSize {
  width: number;
  height: number;
}

/** 開いたカードの大きさの上限（画面から余白を引いた大きさ）。 */
export function openCardBounds(view: ViewSize): CardSize {
  return {
    width: Math.max(320, Math.min(OPEN_CARD_MAX_WIDTH, view.width - VIEW_MARGIN * 2)),
    height: Math.max(240, view.height - VIEW_MARGIN * 2),
  };
}

/** 測れていればその大きさ、測れていなければ見込みの大きさ。開閉が変わった直後は見込みを使う。 */
export function sizeResolver(
  sizes: Readonly<Record<string, MeasuredSize>>,
  openId: string | null,
  view: ViewSize,
): (id: string) => CardSize {
  return (id) => {
    const open = id === openId;
    const measured = sizes[id];
    if (measured && measured.open === open) return measured;
    return open ? openCardBounds(view) : { width: CLOSED_CARD_WIDTH, height: CLOSED_CARD_ESTIMATED_HEIGHT };
  };
}

export function computeLayout(tree: TreeModel, sizeOf: (id: string) => CardSize): Map<string, TreePosition> {
  return layoutCanvas(tree, sizeOf, { columnGap: COLUMN_GAP, rowGap: ROW_GAP, rootGap: ROOT_GAP });
}

function sameNode(prev: CardNode | undefined, next: CardNode): prev is CardNode {
  return (
    prev !== undefined &&
    prev.position.x === next.position.x &&
    prev.position.y === next.position.y &&
    prev.data.open === next.data.open &&
    prev.measured?.width === next.measured?.width &&
    prev.measured?.height === next.measured?.height
  );
}

/**
 * React Flow のノードとエッジ。
 * - 測れている大きさは measured として渡す：React Flow は新しいノードのオブジェクトを受け取ると測り直すまで
 *   visibility: hidden にするので、渡さないと並べ直しやスナップショットの更新のたびに開いたカードが一瞬隠れ、
 *   入力中の欄からフォーカスが外れる（IME の変換も切れる）
 * - 位置・開閉・大きさが変わらないノードは前回のオブジェクト（previous）を使い回す
 * - 開いたカードは配列の先頭に置く。外部で parent が書き換わって並び順が変わっても、React が開いたカードの
 *   DOM を動かさない（動かすと入力中の欄からフォーカスと変換が外れる）。重なりの順は zIndex で決める
 */
export function buildFlow(
  tree: TreeModel,
  layout: ReadonlyMap<string, TreePosition>,
  diffs: ReadonlyMap<string, ConfigDiffResult | null>,
  openId: string | null,
  sizes: Readonly<Record<string, MeasuredSize>> = {},
  previous: readonly CardNode[] = [],
): { nodes: CardNode[]; edges: BranchEdgeType[] } {
  const before = new Map(previous.map((n) => [n.id, n]));
  const order = openId !== null && tree.byId.has(openId) ? [openId, ...tree.order.filter((id) => id !== openId)] : tree.order;
  const nodes: CardNode[] = order.map((id) => {
    const next: CardNode = {
      id,
      type: "card" as const,
      position: layout.get(id) ?? { x: 0, y: 0 },
      measured: sizes[id] ? { width: sizes[id].width, height: sizes[id].height } : undefined,
      data: { id, open: id === openId },
      draggable: false,
      connectable: false,
      selectable: false,
      focusable: false,
      deletable: false,
      zIndex: id === openId ? 10 : 1,
    };
    const prev = before.get(id);
    return sameNode(prev, next) ? prev : next;
  });
  const edges: BranchEdgeType[] = tree.order.flatMap((id) => {
    const item = tree.byId.get(id);
    if (!item || item.parentId === null) return [];
    const diff = diffs.get(id) ?? null;
    const reasonMissing = (item.node.meta.diffOverrideReason ?? "").trim() === "";
    return [
      {
        id: `${item.parentId}->${id}`,
        source: item.parentId,
        target: id,
        type: "branch" as const,
        selectable: false,
        focusable: false,
        deletable: false,
        data:
          item.node.meta.type === "issue"
            ? { count: null, caution: false, toIssue: true }
            : { count: diff ? diff.countedChangeCount : null, caution: Boolean(diff?.needsControlReason && reasonMissing) },
      },
    ];
  });
  return { nodes, edges };
}
