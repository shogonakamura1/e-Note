/** プロジェクトを開いているときの画面：上部バーと、全面のキャンバス。docs/architecture.md 6.1。 */
import { useClaudeStore } from "../state/claudeStore";
import { startCreateStart, useCreateFlowStore } from "../state/createFlowStore";
import { useProjectStore } from "../state/projectStore";
import { Canvas } from "./canvas/Canvas";
import { ClaudePanel } from "./claude/ClaudePanel";
import { CreateFlowModal } from "./gate/CreateFlowModal";
import { TopBar } from "./topbar/TopBar";
import { useProjectSettingsLoader } from "../state/settingsStore";

function EmptyProject() {
  const preparing = useCreateFlowStore((s) => s.preparing);
  return (
    <div className="empty-canvas">
      <div className="empty-page">
        <p className="empty-page__title">このプロジェクトにはまだノードがありません</p>
        <button type="button" className="btn btn--primary" disabled={preparing} onClick={() => void startCreateStart()}>
          出発点を作る
        </button>
      </div>
    </div>
  );
}

export function Workspace() {
  useProjectSettingsLoader();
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
