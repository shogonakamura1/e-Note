/**
 * 上部バー（表紙色）。操作部品以外は data-tauri-drag-region でウィンドウを動かせる。
 * 左は macOS の信号機ボタンのぶん空ける（--traffic-light-inset）。
 */
import { useState } from "react";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import { useProjectStore } from "../../state/projectStore";
import { ClaudeButton } from "./ClaudeButton";
import { DebtButton } from "./DebtButton";
import { ExperimentsMdButton } from "./ExperimentsMdButton";
import { ExportDialog } from "./ExportDialog";
import { IssuesButton } from "./IssuesButton";
import { OrphanDraftsButton } from "./OrphanDraftsButton";
import { ProjectMenu } from "./ProjectMenu";
import { TodoButton } from "./TodoButton";

export function TopBar() {
  const snapshot = useProjectStore((s) => s.snapshot);
  // 書き出しの対象：開いているカード。閉じていれば最後に開いたカード
  const targetId = useProjectStore((s) => s.openId ?? s.lastOpenedId);
  const derived = useProjectDerived();
  const [exporting, setExporting] = useState(false);
  if (!snapshot || !derived) return <header className="topbar" data-tauri-drag-region />;

  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="topbar__group" data-tauri-drag-region>
        <ProjectMenu name={snapshot.name} root={snapshot.root} />
      </div>
      <div className="topbar__spacer" data-tauri-drag-region />
      <div className="topbar__group topbar__group--end" data-tauri-drag-region>
        <OrphanDraftsButton />
        <TodoButton todos={derived.todos} />
        <DebtButton debtNodes={derived.debtNodes} />
        <IssuesButton issues={snapshot.issues} />
        <span className="topbar__divider" aria-hidden="true" data-tauri-drag-region />
        <button type="button" className="topbar__button" disabled={targetId === null} title={targetId ? `${targetId} までを書き出す` : "カードを開くと、そのカードまでを書き出せます"} onClick={() => setExporting(true)}>
          書き出す
        </button>
        <ExperimentsMdButton root={snapshot.root} state={snapshot.experimentsMd} />
        <span className="topbar__divider" aria-hidden="true" data-tauri-drag-region />
        <ClaudeButton />
      </div>
      {exporting && targetId ? <ExportDialog snapshot={snapshot} targetId={targetId} onClose={() => setExporting(false)} /> : null}
    </header>
  );
}
