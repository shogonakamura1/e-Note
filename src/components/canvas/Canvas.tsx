/**
 * キャンバス（表紙の色）。カードを木の形に自動で並べる（layoutCanvas）。ドラッグ・接続はしない。
 * パン：ドラッグ。ズーム：ホイール（Ctrl なし）／ピンチ。docs/architecture.md 6.4。
 * 縮小は木の全体が画面の約半分に見えるまで、移動は木の周りだけ（viewLimits）。動かしている間は右下に小さな地図。
 * 木の下には「新しい出発点」の枠（親のない実験を作る）。
 *
 * 開いたカードの中の操作を奪わないよう、React Flow のキー操作（削除・選択・パン/ズームの起動キー）は切る。
 */
import { MiniMap, ReactFlow, ReactFlowProvider, type EdgeTypes, type NodeTypes } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import { closeCard } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { BranchEdge } from "./BranchEdge";
import { CanvasCard } from "./CanvasCard";
import { CanvasContext } from "./canvasContext";
import {
  ADD_BUTTON_SIZE,
  CLOSED_CARD_WIDTH,
  HANDLE_TOP,
  OPEN_CARD_MAX_WIDTH,
  VIEW_MARGIN,
  buildFlow,
  computeLayout,
  newRootSlotPosition,
  sizeResolver,
  type CardNode,
  type ViewSize,
} from "./canvasModel";
import { useCardSizeStore, useCardSizes } from "./cardSizeStore";
import { useCanvasViewport } from "./useCanvasViewport";
import { useMoveIndicator } from "./useMoveIndicator";
import { NewRootSlot } from "./NewRootSlot";
import { treeBounds } from "./viewLimits";
import { useSettled } from "./useSettled";

const NODE_TYPES: NodeTypes = { card: CanvasCard };
const EDGE_TYPES: EdgeTypes = { branch: BranchEdge };
const MINIMAP_SIZE = { width: 168, height: 112 };
const minimapNodeClass = (node: CardNode) => (node.data.open ? "is-open" : "");

/** カードの寸法は TS の定数が正。CSS には変数として流し込む（canvas.css）。 */
const SIZE_VARS = {
  "--closed-card-w": `${CLOSED_CARD_WIDTH}px`,
  "--open-card-max-w": `${OPEN_CARD_MAX_WIDTH}px`,
  "--view-margin": `${VIEW_MARGIN}px`,
  "--add-size": `${ADD_BUTTON_SIZE}px`,
  "--handle-top": `${HANDLE_TOP}px`,
};

function useViewSize(ref: RefObject<HTMLDivElement | null>): ViewSize {
  const [size, setSize] = useState<ViewSize>({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () =>
      setSize((prev) =>
        prev.width === el.clientWidth && prev.height === el.clientHeight ? prev : { width: el.clientWidth, height: el.clientHeight },
      );
    measure();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref]);
  return size;
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** Esc で閉じる（入力欄の外で、変換中でないとき。モーダル・一覧が開いていれば、そちらが先）。 */
function useEscapeToClose(openId: string | null) {
  useEffect(() => {
    if (openId === null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if (isEditable(event.target)) return;
      if (document.querySelector("dialog[open], .popover__panel")) return;
      void closeCard();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openId]);
}

function useFlowModel(root: string | null, view: ViewSize) {
  const derived = useProjectDerived();
  const openId = useProjectStore((s) => s.openId);
  const sizes = useCardSizes(root);
  const retain = useCardSizeStore((s) => s.retain);
  const ids = useMemo(() => new Set(derived?.tree.order ?? []), [derived]);
  useEffect(() => retain(ids), [ids, retain]);
  const sizeOf = useMemo(() => sizeResolver(sizes, openId, view), [sizes, openId, view]);
  const layout = useMemo(() => (derived ? computeLayout(derived.tree, sizeOf) : new Map()), [derived, sizeOf]);
  // 前回のノードを使い回すための控え。描画が確定したあと（layout effect）で書き換える
  const previous = useRef<CardNode[]>([]);
  const flow = useMemo(
    () =>
      derived
        ? buildFlow(derived.tree, layout, derived.diffs, openId, sizes, previous.current)
        : { nodes: [], edges: [] },
    [derived, layout, openId, sizes],
  );
  useLayoutEffect(() => {
    previous.current = flow.nodes;
  }, [flow]);
  const allMeasured = ids.size > 0 && [...ids].every((id) => sizes[id] !== undefined && sizes[id].open === (id === openId));
  const tree = derived?.tree;
  const parentOf = useMemo(() => (id: string) => tree?.byId.get(id)?.parentId ?? null, [tree]);
  return { openId, sizes, sizeOf, layout, flow, allMeasured, parentOf };
}

/**
 * 空き所クリックで閉じるのは、押した所が pane そのものだったときだけ。
 * 開いたカードの中で文字を選択してカードの外で離すと、click は共通の祖先の pane に届くため。
 */
function usePaneClickToClose() {
  const pressedOnPane = useRef(false);
  return {
    onPointerDownCapture: (event: PointerEvent<HTMLDivElement>) => {
      pressedOnPane.current = event.target instanceof Element && event.target.classList.contains("react-flow__pane");
    },
    onPaneClick: () => {
      if (pressedOnPane.current) void closeCard();
    },
  };
}

function CanvasFlow() {
  const ref = useRef<HTMLDivElement>(null);
  const view = useViewSize(ref);
  const root = useProjectStore((s) => s.snapshot?.root ?? null);
  const { openId, sizes, sizeOf, layout, flow, allMeasured, parentOf } = useFlowModel(root, view);
  const move = useMoveIndicator();
  const { ensureVisible, limits } = useCanvasViewport({
    root,
    openId,
    layout,
    sizeOf,
    sizes,
    allMeasured,
    view,
    parentOf,
    containerRef: ref,
    userMoving: move.moving,
  });
  const tools = useMemo(() => ({ ensureVisible }), [ensureVisible]);
  const slotPosition = useMemo(() => {
    const tree = treeBounds(layout, sizeOf);
    return tree === null ? null : newRootSlotPosition(tree);
  }, [layout, sizeOf]);
  const settled = useSettled(allMeasured);
  const pane = usePaneClickToClose();
  useEscapeToClose(openId);
  const style = {
    ...SIZE_VARS,
    "--canvas-w": `${view.width}px`,
    "--canvas-h": `${view.height}px`,
  } as CSSProperties;

  return (
    <div
      ref={ref}
      className={`canvas ${settled ? "is-settled" : "is-measuring"} ${openId ? "has-open" : ""}`}
      style={style}
      onPointerDownCapture={pane.onPointerDownCapture}
      onScroll={(e) => {
        // 画面外の要素へフォーカスが移ったときにブラウザが overflow:hidden の枠をずらすのを戻す
        e.currentTarget.scrollTop = 0;
        e.currentTarget.scrollLeft = 0;
      }}
    >
      <CanvasContext.Provider value={tools}>
        <ReactFlow
          nodes={flow.nodes}
          edges={flow.edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          panActivationKeyCode={null}
          zoomActivationKeyCode={null}
          disableKeyboardA11y
          panOnScroll={false}
          panOnDrag
          zoomOnScroll
          zoomOnPinch
          zoomOnDoubleClick={false}
          minZoom={limits.minZoom}
          maxZoom={limits.maxZoom}
          translateExtent={limits.translateExtent}
          onMoveStart={move.onMoveStart}
          onMoveEnd={move.onMoveEnd}
          onPaneClick={pane.onPaneClick}
          aria-label="実験の木"
        >
          {slotPosition ? <NewRootSlot position={slotPosition} /> : null}
          <MiniMap<CardNode>
            className={`canvas-minimap ${move.visible ? "is-visible" : ""}`}
            position="bottom-right"
            style={MINIMAP_SIZE}
            nodeClassName={minimapNodeClass}
            nodeBorderRadius={6}
            maskStrokeWidth={1.5}
            offsetScale={8}
            ariaLabel="全体の中で見ている場所"
          />
        </ReactFlow>
      </CanvasContext.Provider>
    </div>
  );
}

export function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasFlow />
    </ReactFlowProvider>
  );
}
