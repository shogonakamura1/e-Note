/**
 * キャンバス上の 1 枚。閉じていれば概要（ClosedCard）、開いていればノードのページ（OpenCard）。
 * React Flow のノードは id と type が変わらないので、パン・ズーム・並べ直し・スナップショットの更新では
 * 作り直されない（開いたカードの下書きと IME の変換が途切れない）。
 *
 * 実際の大きさ（ズームの影響を受けない offsetWidth / offsetHeight）を測って報告し、キャンバスはそれで並べ直す。
 */
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useLayoutEffect, useRef } from "react";
import { deriveProject } from "../../hooks/useProjectDerived";
import { useProjectStore } from "../../state/projectStore";
import { useCardSizeStore } from "./cardSizeStore";
import { HANDLE_TOP, type CardNode } from "./canvasModel";
import { useCanvasContext } from "./canvasContext";
import { AddChildButton } from "./AddChildButton";
import { ClosedCard } from "./ClosedCard";
import { OpenCard } from "./OpenCard";

const HANDLE_STYLE = { top: HANDLE_TOP };

function useReportSize(root: string, id: string, open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useCardSizeStore((s) => s.report);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => report(root, id, { width: el.offsetWidth, height: el.offsetHeight, open });
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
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
  }, [root, id, open, report]);
  return ref;
}

export function CanvasCard({ data }: NodeProps<CardNode>) {
  const { id, open } = data;
  const root = useProjectStore((s) => s.snapshot?.root ?? "");
  const ref = useReportSize(root, id, open);
  // 毎回の配列の探索を避け、スナップショットごとに 1 回作る Map で引く
  const node = useProjectStore((s) => (s.snapshot ? (deriveProject(s.snapshot).byId.get(id) ?? null) : null));
  const { ensureVisible } = useCanvasContext();
  if (!node) return null;
  return (
    <div ref={ref} className={`canvas-card ${open ? "is-open" : "is-closed"}`}>
      <Handle type="target" position={Position.Left} style={HANDLE_STYLE} className="canvas-card__handle" isConnectable={false} />
      {open ? <OpenCard node={node} /> : <ClosedCard node={node} onFocusCard={ensureVisible} />}
      <AddChildButton nodeId={node.id} nodeType={node.meta.type} />
      <Handle type="source" position={Position.Right} style={HANDLE_STYLE} className="canvas-card__handle" isConnectable={false} />
    </div>
  );
}
