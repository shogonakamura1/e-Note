/**
 * summary.md。外部（AI）が書いた内容なので react-markdown で安全に描画し（生 HTML は描画しない）、
 * リンクはクリックしても遷移しない・外部の画像は読み込まない（WebView が外へ飛ぶと戻れないため）。
 */
import { useState } from "react";
import { useDraftField } from "../../../hooks/useDraftField";
import { AutoTextarea } from "../../ui/AutoTextarea";
import { InertMarkdown } from "../../ui/InertMarkdown";
import { ConflictNotice } from "../ConflictNotice";
import { useStashTarget } from "../nodePageContext";
import { OrphanNotes } from "../OrphanNotes";

export interface SummaryBlockProps {
  summary: string | null;
  onSave: (content: string) => Promise<void>;
}


interface SummaryEditorProps {
  summary: string;
  onSave: (content: string) => Promise<void>;
  onClose: () => void;
}

function SummaryEditor({ summary, onSave, onClose }: SummaryEditorProps) {
  const field = useDraftField({
    remote: summary,
    save: onSave,
    autosave: false,
    label: "summary.md",
    stashAs: useStashTarget("summary.md"),
  });
  return (
    <div className="summary-editor">
      <AutoTextarea className="summary-editor__input" aria-label="summary.md" spellCheck={false} minRows={5} {...field.inputProps} />
      {field.conflict !== null ? (
        <ConflictNotice external={field.conflict} onAccept={field.acceptRemote} onKeepMine={field.keepMine} />
      ) : null}
      <div className="config-editor__actions">
        <button
          type="button"
          className="btn btn--quiet"
          onClick={() => {
            // 自分でやめたので、下書きは捨てる（退避しない）
            field.discard();
            onClose();
          }}
        >
          やめる
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={field.saving}
          onClick={() => void field.flush().then((ok) => ok && onClose())}
        >
          summary.md を保存
        </button>
      </div>
    </div>
  );
}

export function SummaryBlock({ summary, onSave }: SummaryBlockProps) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="slip slip--summary">
      <div className="slip__caption">
        <span>summary.md</span>
        {!editing ? (
          <button type="button" className="slip__action" onClick={() => setEditing(true)}>
            {summary === null ? "summary.md を書く" : "summary.md を編集"}
          </button>
        ) : null}
      </div>
      {editing ? (
        <SummaryEditor summary={summary ?? ""} onSave={onSave} onClose={() => setEditing(false)} />
      ) : summary === null || summary.trim() === "" ? (
        <p className="slip__empty">summary.md はまだありません。結果の要約（事実のみ）は AI に書かせても構いません。</p>
      ) : (
        <InertMarkdown>{summary}</InertMarkdown>
      )}
      <OrphanNotes field="summary.md" />
    </div>
  );
}
