/**
 * 開いたカード＝ノードのページ（方眼紙）。中のスクロール・文字の選択・キー操作をキャンバスに渡さない：
 * nowheel（中のスクロールはパンにならない）、nodrag / nopan（中のドラッグはパンにならない）。
 * Backspace / Delete は React Flow 側で無効にしてある（Canvas の deleteKeyCode={null}）。
 *
 * NodePage の key はプロジェクトとノードで決まり、パン・ズーム・並べ直し・スナップショットの更新では変わらない。
 */
import type { ExperimentNode } from "../../lib/types";
import { useProjectStore } from "../../state/projectStore";
import { NodePage } from "../node-page/NodePage";

export interface OpenCardProps {
  node: ExperimentNode;
}

export function OpenCard({ node }: OpenCardProps) {
  const snapshot = useProjectStore((s) => s.snapshot);
  if (!snapshot) return null;
  return (
    <div
      className={`open-card open-card--${node.meta.type} nodrag nopan nowheel`}
      role="region"
      aria-label={`開いたカード ${node.id} ${node.meta.title}`}
      data-open-id={node.id}
      tabIndex={-1}
    >
      <div className="open-card__scroll page-scroll">
        <NodePage key={`${snapshot.root}\n${node.id}`} snapshot={snapshot} node={node} />
      </div>
    </div>
  );
}
