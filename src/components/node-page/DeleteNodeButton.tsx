/**
 * ノードの見出しの「削除」と確認（docs/architecture.md 6.5）。フォルダはゴミ箱へ移し、子は親につなぎ直す。
 * ブラウザの confirm は使わない（アプリのモーダルで、何が起きるかを先に見せる）。
 */
import { useState } from "react";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import type { ExperimentNode } from "../../lib/types";
import { deleteNode } from "../../state/projectActions";
import { Modal } from "../ui/Modal";

interface DeleteDialogProps {
  node: ExperimentNode;
  onClose: () => void;
}

function DeleteDialog({ node, onClose }: DeleteDialogProps) {
  const derived = useProjectDerived();
  const [busy, setBusy] = useState(false);
  const children = derived?.tree.byId.get(node.id)?.childIds ?? [];
  const parentId = node.meta.parent;
  const confirm = async () => {
    setBusy(true);
    const ok = await deleteNode(node.id);
    if (!ok) setBusy(false);
    else onClose();
  };
  return (
    <Modal title={`${node.id} を削除`} eyebrow={node.meta.title} tone="brake" onClose={onClose}>
      <p className="modal__text">
        <code>nodes/{node.dirName}</code> をゴミ箱に移します。
      </p>
      {children.length > 0 ? (
        <p className="modal__text">
          {children.join("・")} は{parentId ? ` ${parentId} の下につなぎ直します。` : "親のないノードになります。"}
        </p>
      ) : null}
      {node.runs.length > 0 ? <p className="modal__text">結果（run {node.runs.length} 件）も一緒に移ります。</p> : null}
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onClose}>
          やめる
        </button>
        <button type="button" className="btn btn--brake" disabled={busy} onClick={() => void confirm()}>
          削除する
        </button>
      </div>
    </Modal>
  );
}

export function DeleteNodeButton({ node }: { node: ExperimentNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn--quiet node-header__delete" onClick={() => setOpen(true)}>
        削除
      </button>
      {open ? <DeleteDialog node={node} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
