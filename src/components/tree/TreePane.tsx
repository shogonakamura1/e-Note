/**
 * ツリー（表紙）。React Flow のインデント型レイアウト。ドラッグ・接続はしない。
 * スクロールでパン、ピンチでズーム。初期表示は等倍・左上寄せ。
 */
import { ReactFlow, ReactFlowProvider, type EdgeTypes, type NodeTypes } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import { useProjectStore } from "../../state/projectStore";
import { BranchEdge } from "./BranchEdge";
import { TreeCard } from "./TreeCard";
import { useEnsureVisible } from "./treeKeyboard";
import { buildFlow } from "./treeModel";

const NODE_TYPES: NodeTypes = { card: TreeCard };
const EDGE_TYPES: EdgeTypes = { branch: BranchEdge };
const DEFAULT_VIEWPORT = { x: 0, y: 0, zoom: 1 };

function usePaneWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    // 観測コールバックの中でレイアウトを変えると「ResizeObserver loop」になるので、次のフレームに回す
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setWidth(el.clientWidth));
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref]);
  return width;
}

function TreeFlow() {
  const derived = useProjectDerived();
  const selectedId = useProjectStore((s) => s.selectedId);
  const ref = useRef<HTMLDivElement>(null);
  const width = usePaneWidth(ref);
  const ensureVisible = useEnsureVisible();
  const flow = useMemo(
    () => (derived ? buildFlow(derived.tree, derived.diffs, selectedId, width) : { nodes: [], edges: [] }),
    [derived, selectedId, width],
  );

  useEffect(() => {
    if (selectedId) ensureVisible(selectedId);
  }, [selectedId, ensureVisible]);

  return (
    <div className="tree-pane__flow" ref={ref}>
      <ReactFlow
        nodes={flow.nodes}
        edges={flow.edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        defaultViewport={DEFAULT_VIEWPORT}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        panOnScroll
        panOnDrag
        zoomOnScroll={false}
        zoomOnPinch
        zoomOnDoubleClick={false}
        minZoom={0.5}
        maxZoom={1.6}
        translateExtent={[[-200, -40], [Infinity, Infinity]]}
        aria-label="実験の木"
      />
    </div>
  );
}

export function TreePane() {
  const derived = useProjectDerived();
  const count = derived?.tree.order.length ?? 0;
  return (
    <nav className="tree-pane" aria-label="実験の木">
      <p className="tree-pane__head">
        <span>実験の木</span>
        <span className="tree-pane__count">{count} ノード</span>
      </p>
      {count === 0 ? <p className="tree-pane__empty">ノードはまだありません。右のページから最初のノードを作れます。</p> : null}
      <ReactFlowProvider>
        <TreeFlow />
      </ReactFlowProvider>
    </nav>
  );
}
