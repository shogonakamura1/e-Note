/**
 * Claude の下書き（結果サマリ・条件の変更案）を、人が見て保存するところ。
 * 保存を押すまでファイルには何も書かない。保存先は頼んだときのプロジェクトのノード。
 */
import { useMemo, useState } from "react";
import { buildLineDiff, foldUnchangedLines } from "../../lib/configDiff";
import type { ClaudeTurn } from "../../lib/claudeTranscript";
import type { ExperimentNode } from "../../lib/types";
import { discardDraft, draftContent, saveDraft, useClaudeStore } from "../../state/claudeStore";

export interface DraftActionsProps {
  turn: ClaudeTurn;
  /** 下書きの宛先のノード（いまのスナップショット）。消えていれば null。 */
  node: ExperimentNode | null;
}

function ConfigDiff({ current, proposed }: { current: string; proposed: string }) {
  const lines = useMemo(() => foldUnchangedLines(buildLineDiff(current, proposed), 1), [current, proposed]);
  return (
    <ol className="line-diff claude-draft__diff" aria-label="config.yaml の変更案（いまの内容との差分）">
      {lines.map((line, i) =>
        line.kind === "folded" ? (
          <li key={i} className="line-diff__line claude-draft__folded">
            変わらない {line.count} 行
          </li>
        ) : (
          <li key={i} className={`line-diff__line line-diff__line--${line.kind}`}>
            <span className="line-diff__sign" aria-hidden="true">
              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
            </span>
            <span className="sr-only">{line.kind === "added" ? "追加行" : line.kind === "removed" ? "削除行" : ""}</span>
            <span className="line-diff__text">{line.text || " "}</span>
          </li>
        ),
      )}
    </ol>
  );
}

const TARGET: Record<"summary" | "config" | "runNotes", string> = { summary: "summary.md", config: "config.yaml", runNotes: "run-notes.md" };

export function DraftActions({ turn, node }: DraftActionsProps) {
  const state = useClaudeStore((s) => s.drafts[turn.runId]);
  const [saving, setSaving] = useState(false);
  if (turn.mode === "ask" || turn.status !== "done") return null;
  const file = TARGET[turn.mode];
  const content = draftContent(turn);

  if (state === "saved") return <p className="claude-draft__done">{file} に保存しました。</p>;
  if (state === "discarded") return <p className="claude-draft__done">この下書きは捨てました。</p>;
  if (node === null) return <p className="claude-draft__note">宛先のノード {turn.nodeId} が見つからないので、保存できません。</p>;
  if (content === null) {
    return (
      <p className="claude-draft__note">
        {turn.mode === "config" ? "変更案が見つかりませんでした。" : "下書きが空でした。"}
      </p>
    );
  }
  const current = turn.mode === "config" ? (node.configRaw ?? "") : turn.mode === "runNotes" ? (node.runNotes ?? "") : (node.summary ?? "");
  const unchanged = current.trim() === content.trim();

  return (
    <div className="claude-draft">
      {turn.mode === "config" ? <ConfigDiff current={current} proposed={content} /> : null}
      {unchanged ? <p className="claude-draft__note">いまの {file} と同じ内容です。</p> : null}
      {turn.mode !== "config" && current !== "" && !unchanged ? <p className="claude-draft__note">いまの {file} を置き換えます。</p> : null}
      {turn.mode === "config" && node.hasResults ? (
        <p className="claude-draft__warn">この実験にはもう結果が入っています。条件を変えると、結果を出した設定と食い違います。</p>
      ) : null}
      <div className="claude-draft__buttons">
        <button
          type="button"
          className="btn btn--primary btn--small"
          disabled={saving || unchanged}
          onClick={() => {
            setSaving(true);
            void saveDraft(turn).finally(() => setSaving(false));
          }}
        >
          {saving ? "保存中…" : turn.mode === "config" ? "config.yaml に反映" : `${file} に保存`}
        </button>
        <button type="button" className="btn btn--quiet btn--small" onClick={() => discardDraft(turn.runId)}>
          捨てる
        </button>
      </div>
    </div>
  );
}
