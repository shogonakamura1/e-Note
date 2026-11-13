/**
 * 書き出す前の確認。経路と、経路上で「予測とのズレ」「考察」が空のノード（listPresentationReminders）を朱で並べる。
 * ここが presentation トリガーの再通知。項目を選ぶとそのノードへ移動、「このまま書き出す」で保存ダイアログへ。
 */
import { useMemo, useState } from "react";
import { api } from "../../lib/api";
import { listPresentationReminders, missingReflection } from "../../lib/debt";
import { buildExportMarkdown, suggestExportFileName } from "../../lib/exportMarkdown";
import { pathFromRoot } from "../../lib/tree";
import type { ExperimentNode, ProjectSnapshot } from "../../lib/types";
import { deriveProject } from "../../hooks/useProjectDerived";
import { flushPendingSaves } from "../../state/pendingSaves";
import { selectNode } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { notify, reportError } from "../../state/toastStore";
import { SECTION_LABELS } from "../ui/format";
import { Modal } from "../ui/Modal";

export interface ExportDialogProps {
  snapshot: ProjectSnapshot;
  targetId: string;
  onClose: () => void;
}

function missingLabel(node: ExperimentNode): string {
  return `${missingReflection(node).map((s) => SECTION_LABELS[s]).join("と")}が空`;
}

/** 書き出す前に保存を済ませる。保存できない欄が残れば書き出さない（古い内容を書き出さない）。 */
async function exportNow(targetId: string): Promise<boolean> {
  if (!(await flushPendingSaves())) return false;
  const snapshot = useProjectStore.getState().snapshot;
  if (!snapshot) return false;
  const content = buildExportMarkdown(snapshot, targetId);
  const path = await api.exportMarkdown(suggestExportFileName(snapshot, targetId), content);
  if (path !== null) notify(`書き出しました：${path}`);
  return path !== null;
}

export function ExportDialog({ snapshot, targetId, onClose }: ExportDialogProps) {
  const [busy, setBusy] = useState(false);
  const { tree, byId } = deriveProject(snapshot);
  const pathIds = useMemo(() => pathFromRoot(tree, targetId), [tree, targetId]);
  const reminders = useMemo(() => listPresentationReminders(snapshot.nodes, pathIds), [snapshot.nodes, pathIds]);
  const reminderIds = new Set(reminders.map((n) => n.id));
  const target = byId.get(targetId);

  const go = (id: string) => {
    onClose();
    void selectNode(id);
  };
  const run = async () => {
    setBusy(true);
    try {
      if (await exportNow(targetId)) onClose();
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`${targetId} までを書き出す`} eyebrow={target?.meta.title} tone={reminders.length > 0 ? "brake" : "plain"} onClose={onClose}>
      <p className="export__lead">ルートから {targetId} までの判断過程を Markdown にします。空欄は「（未記入）」と書き出されます。</p>
      <ol className="export-path" aria-label="書き出す経路">
        {pathIds.map((id) => {
          const node = byId.get(id);
          if (!node) return null;
          const owing = reminderIds.has(id);
          return (
            <li key={id} className={`export-path__item ${owing ? "is-owing" : ""}`}>
              <button type="button" className="export-path__link" onClick={() => go(id)}>
                <span className="export-path__id">{id}</span>
                <span className="export-path__title">{node.meta.title}</span>
              </button>
              {owing ? <span className="export-path__missing">{missingLabel(node)}</span> : null}
            </li>
          );
        })}
      </ol>
      {reminders.length > 0 ? (
        <p className="export__warn" role="alert">
          {reminders.length} 件のノードで考察が空のままです。発表で「何がわかったか」を聞かれたら答えられますか。選ぶとそのノードへ移ります。
        </p>
      ) : (
        <p className="export__ok">経路上のノードは、予測とのズレと考察まで書かれています。</p>
      )}
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          やめる
        </button>
        <button type="button" className="btn btn--primary" disabled={busy} data-autofocus onClick={() => void run()}>
          {reminders.length > 0 ? "このまま書き出す" : "書き出す"}
        </button>
      </div>
    </Modal>
  );
}
