/** プロジェクトを開いているときの画面：上部バーと、全面のキャンバス。docs/architecture.md 6.1。 */
import { useClaudeStore } from "../state/claudeStore";
import { startCreateExperiment, useCreateFlowStore } from "../state/createFlowStore";
import { useProjectStore } from "../state/projectStore";
import { Canvas } from "./canvas/Canvas";
import { ClaudePanel } from "./claude/ClaudePanel";
import { CreateFlowModal } from "./gate/CreateFlowModal";
import { TopBar } from "./topbar/TopBar";

function EmptyProject() {
  const preparing = useCreateFlowStore((s) => s.preparing);
  return (
    <div className="empty-canvas">
      <div className="empty-page">
        <p className="empty-page__title">このプロジェクトにはまだノードがありません</p>
        <p className="empty-page__text">
          最初の実験（ルート）を作ると、<code>nodes/0001-…/</code> と config.yaml の雛形ができます。
          何を確かめたいのか、なぜそこから始めるのかを書いてから始めましょう。
        </p>
        <button type="button" className="btn btn--primary" disabled={preparing} onClick={() => void startCreateExperiment(null)}>
          最初のノードを作る
        </button>
      </div>
    </div>
  );
}

export function Workspace() {
  const empty = useProjectStore((s) => (s.snapshot?.nodes.length ?? 0) === 0);
  const claudeOpen = useClaudeStore((s) => s.open);
  return (
    <div className="workspace">
      <TopBar />
      <div className="workspace__row">
        <main className="workspace__body" id="canvas">
          {empty ? <EmptyProject /> : <Canvas />}
        </main>
        {claudeOpen ? <ClaudePanel /> : null}
      </div>
      <CreateFlowModal />
    </div>
  );
}
