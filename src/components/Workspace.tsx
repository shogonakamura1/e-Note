/** プロジェクトを開いているときの画面：上部バー、ツリー（表紙）、ノードのページ（方眼紙）。 */
import { useEffect, useRef, useState } from "react";
import { useSelectedNode } from "../hooks/useProjectDerived";
import { startCreateChild, useCreateFlowStore } from "../state/createFlowStore";
import { loadTreeCollapsed, loadTreeWidth, saveTreeCollapsed, saveTreeWidth } from "../state/persist";
import { useProjectStore } from "../state/projectStore";
import { CreateFlowModal } from "./gate/CreateFlowModal";
import { NodePage } from "./node-page/NodePage";
import { TopBar } from "./topbar/TopBar";
import { TreePane } from "./tree/TreePane";
import { TreeResizer } from "./tree/TreeResizer";

const TREE_MIN = 240;
const TREE_MAX = 560;
const TREE_DEFAULT = 340;

function EmptyProject() {
  const preparing = useCreateFlowStore((s) => s.preparing);
  return (
    <div className="empty-page">
      <p className="empty-page__title">このプロジェクトにはまだノードがありません</p>
      <p className="empty-page__text">
        最初の実験（ルート）を作ると、<code>nodes/0001-…/</code> と config.yaml の雛形ができます。
        何を確かめたいのか、なぜそこから始めるのかを書いてから始めましょう。
      </p>
      <button type="button" className="btn btn--primary" disabled={preparing} onClick={() => void startCreateChild(null)}>
        最初のノードを作る
      </button>
    </div>
  );
}

function PageArea() {
  const snapshot = useProjectStore((s) => s.snapshot);
  const node = useSelectedNode();
  const scrollRef = useRef<HTMLDivElement>(null);
  const nodeId = node?.id ?? null;
  useEffect(() => {
    // ノードを切り替えたらページの頭から見せる
    scrollRef.current?.scrollTo({ top: 0 });
  }, [nodeId]);
  if (!snapshot) return null;
  return (
    <main className="page-area" id="page">
      <div className="page-scroll" ref={scrollRef}>
        {snapshot.nodes.length === 0 ? <EmptyProject /> : node ? <NodePage key={`${snapshot.root}\n${node.id}`} snapshot={snapshot} node={node} /> : null}
      </div>
    </main>
  );
}

export function Workspace() {
  const [width, setWidth] = useState(() => loadTreeWidth(TREE_DEFAULT));
  const [collapsed, setCollapsed] = useState(loadTreeCollapsed);
  const toggle = () => {
    const next = !collapsed;
    saveTreeCollapsed(next);
    setCollapsed(next);
  };
  return (
    <div className={`workspace ${collapsed ? "is-tree-collapsed" : ""}`} style={{ ["--tree-width" as string]: `${width}px` }}>
      <TopBar treeCollapsed={collapsed} onToggleTree={toggle} />
      <div className="workspace__body">
        {collapsed ? null : (
          <>
            <TreePane />
            <TreeResizer width={width} min={TREE_MIN} max={TREE_MAX} onChange={setWidth} onCommit={saveTreeWidth} />
          </>
        )}
        <PageArea />
      </div>
      <CreateFlowModal />
    </div>
  );
}
