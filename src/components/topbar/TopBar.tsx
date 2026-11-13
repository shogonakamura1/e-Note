/**
 * 上部バー（表紙色）。操作部品以外は data-tauri-drag-region でウィンドウを動かせる。
 * 左は macOS の信号機ボタンのぶん空ける（--traffic-light-inset）。
 */
import { useState } from "react";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import { useProjectStore } from "../../state/projectStore";
import { DebtButton } from "./DebtButton";
import { ExperimentsMdButton } from "./ExperimentsMdButton";
import { ExportDialog } from "./ExportDialog";
import { IssuesButton } from "./IssuesButton";
import { ProjectMenu } from "./ProjectMenu";

export interface TopBarProps {
  treeCollapsed: boolean;
  onToggleTree: () => void;
}

export function TopBar({ treeCollapsed, onToggleTree }: TopBarProps) {
  const snapshot = useProjectStore((s) => s.snapshot);
  const selectedId = useProjectStore((s) => s.selectedId);
  const derived = useProjectDerived();
  const [exporting, setExporting] = useState(false);
  if (!snapshot || !derived) return <header className="topbar" data-tauri-drag-region />;

  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="topbar__group" data-tauri-drag-region>
        <ProjectMenu name={snapshot.name} root={snapshot.root} />
        <button
          type="button"
          className="topbar__button topbar__button--icon"
          aria-pressed={!treeCollapsed}
          aria-label={treeCollapsed ? "ツリーを表示" : "ツリーを隠す"}
          title={treeCollapsed ? "ツリーを表示" : "ツリーを隠す"}
          onClick={onToggleTree}
        >
          <svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true">
            <rect x="0.75" y="0.75" width="16.5" height="12.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
            <path d="M6.5 1v12" stroke="currentColor" strokeWidth="1.3" />
            {treeCollapsed ? null : <rect x="1.5" y="1.5" width="4.5" height="11" fill="currentColor" opacity="0.45" />}
          </svg>
        </button>
      </div>
      <div className="topbar__spacer" data-tauri-drag-region />
      <div className="topbar__group topbar__group--end" data-tauri-drag-region>
        <DebtButton debtNodes={derived.debtNodes} />
        <IssuesButton issues={snapshot.issues} />
        <span className="topbar__divider" aria-hidden="true" data-tauri-drag-region />
        <button type="button" className="topbar__button" disabled={selectedId === null} onClick={() => setExporting(true)}>
          書き出す
        </button>
        <ExperimentsMdButton root={snapshot.root} state={snapshot.experimentsMd} />
      </div>
      {exporting && selectedId ? <ExportDialog snapshot={snapshot} targetId={selectedId} onClose={() => setExporting(false)} /> : null}
    </header>
  );
}
