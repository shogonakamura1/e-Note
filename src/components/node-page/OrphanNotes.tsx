/**
 * この欄で前に保存できなかった入力（src/state/orphanDrafts.ts）。「ロックに間に合わなかった入力」と同じ形で、
 * 薄く・選択してコピーできる・閉じられる。
 */
import { useMemo } from "react";
import { draftsFor, useOrphanDraftStore } from "../../state/orphanDrafts";
import { formatDateTime } from "../ui/format";
import { CopyButton } from "../ui/CopyButton";
import { useNodePageInfo } from "./nodePageContext";

export interface OrphanNotesProps {
  /** 欄を見分ける名前（useDraftField の stashAs.field と同じ）。 */
  field: string;
}

export function OrphanNotes({ field }: OrphanNotesProps) {
  const info = useNodePageInfo();
  const all = useOrphanDraftStore((s) => s.drafts);
  const dismiss = useOrphanDraftStore((s) => s.dismiss);
  const drafts = useMemo(() => (info ? draftsFor(all, info.root, info.nodeId, field) : []), [all, info, field]);
  if (drafts.length === 0) return null;
  return (
    <>
      {drafts.map((d) => (
        <div key={d.key} className="late-input late-input--orphan" role="note" aria-label="保存できなかった入力">
          <p className="late-input__label">
            保存できなかった入力（{formatDateTime(d.savedAt)}）。ファイルには入っていません。残したいときはコピーして書き直してください。
          </p>
          <p className="late-input__text">{d.text}</p>
          <div className="late-input__actions">
            <CopyButton text={d.text} />
            <button type="button" className="btn btn--quiet btn--small" onClick={() => dismiss(d.key)}>
              閉じる
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
