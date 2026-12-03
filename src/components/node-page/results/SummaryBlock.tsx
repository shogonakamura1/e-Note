/**
 * summary.md。数値の結果（runs/）のまとめと、数値で測らない実験の結果（文章）の両方に使う。
 * 中身を書くと、結果が入ったとして予測がロックされる（数値の結果と同じ）。
 * 外部（AI）が書くこともあるので react-markdown で安全に描画し（生 HTML は描画しない）、
 * リンクはクリックしても遷移しない・外部の画像は読み込まない（WebView が外へ飛ぶと戻れないため）。
 */
import { useState } from "react";
import { useDraftField } from "../../../hooks/useDraftField";
import { AutoTextarea } from "../../ui/AutoTextarea";
import { InertMarkdown } from "../../ui/InertMarkdown";
import { ConflictNotice } from "../ConflictNotice";
import { useStashTarget } from "../nodePageContext";
import { OrphanNotes } from "../OrphanNotes";
import { RemoveButton } from "../rows/Block";

export interface SummaryBlockProps {
  summary: string | null;
  /** runs/ に数値の結果があるか（無ければ、ここが結果そのものを書く場所になる）。 */
  hasRuns: boolean;
  onSave: (content: string) => Promise<void>;
  /** 書く状態で開く（＋で出したばかりの空のブロック）。 */
  startEditing?: boolean;
  /** ブロックを外す（中身があれば一度たずねる）。 */
  onRemove?: () => void;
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
      <AutoTextarea id="field-summary" className="summary-editor__input" aria-label="summary.md" spellCheck={false} minRows={5} {...field.inputProps} />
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
          保存
        </button>
      </div>
    </div>
  );
}

function actionLabel(summary: string | null, hasRuns: boolean): string {
  if (summary !== null && summary.trim() !== "") return "編集";
  return hasRuns ? "summary.md を書く" : "結果を書く";
}

export function SummaryBlock({ summary, hasRuns, onSave, startEditing = false, onRemove }: SummaryBlockProps) {
  const [editing, setEditing] = useState(startEditing);
  const hasContent = summary !== null && summary.trim() !== "";
  return (
    <div className="slip slip--summary">
      <div className="slip__caption">
        <span>summary.md</span>
        {!editing ? (
          <span className="slip__actions">
            <button type="button" className="slip__action" onClick={() => setEditing(true)}>
              {actionLabel(summary, hasRuns)}
            </button>
            {onRemove ? <RemoveButton label="結果の文章のブロック" confirm={hasContent} onRemove={onRemove} /> : null}
          </span>
        ) : null}
      </div>
      {editing ? (
        <SummaryEditor summary={summary ?? ""} onSave={onSave} onClose={() => setEditing(false)} />
      ) : summary === null || summary.trim() === "" ? (
        <p className="slip__empty">{hasRuns ? "summary.md はまだありません。" : "まだ書かれていません。"}</p>
      ) : (
        <InertMarkdown>{summary}</InertMarkdown>
      )}
      <OrphanNotes field="summary.md" />
    </div>
  );
}
