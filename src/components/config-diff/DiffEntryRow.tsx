/**
 * diff の 1 キー。変更=赤(旧)/緑(新)、追加=緑、削除=赤の取り消し線。
 * env 系は紫で「環境の差分」、ignored は薄く。
 */
import type { ConfigDiffEntry } from "../../lib/configDiff";
import { LineDiff } from "./LineDiff";

export interface DiffEntryRowProps {
  entry: ConfigDiffEntry;
}

const KIND_LABEL: Record<ConfigDiffEntry["kind"], string> = {
  changed: "変更",
  added: "追加",
  removed: "削除",
  unchanged: "変更なし",
};

interface ValueProps {
  text: string | null;
  side: "old" | "new" | "same";
}

function Value({ text, side }: ValueProps) {
  if (text === null) return null;
  const shown = text === "" ? "（空）" : text;
  return <span className={`diff-value diff-value--${side}`}>{shown}</span>;
}

function ClassTag({ entry }: DiffEntryRowProps) {
  if (entry.keyClass === "env") return <span className="diff-tag diff-tag--env">環境の差分</span>;
  if (entry.keyClass === "ignored") return <span className="diff-tag diff-tag--ignored">数えない</span>;
  return null;
}

export function DiffEntryRow({ entry }: DiffEntryRowProps) {
  const cls = `diff-entry diff-entry--${entry.kind} diff-entry--class-${entry.keyClass}`;
  if (entry.kind === "unchanged") {
    return (
      <li className={cls}>
        <span className="diff-key">{entry.key}</span>
        <Value text={entry.newText} side="same" />
      </li>
    );
  }
  return (
    <li className={cls}>
      <span className="diff-kind">{KIND_LABEL[entry.kind]}</span>
      <span className="diff-key">
        {entry.key}
        <ClassTag entry={entry} />
      </span>
      {entry.lines ? (
        <div className="diff-entry__lines">
          <LineDiff lines={entry.lines} />
        </div>
      ) : (
        <span className="diff-entry__values">
          {entry.kind !== "added" ? <Value text={entry.oldText} side="old" /> : null}
          {entry.kind === "changed" ? (
            <span className="diff-arrow" aria-label="から">
              →
            </span>
          ) : null}
          {entry.kind !== "removed" ? <Value text={entry.newText} side="new" /> : null}
        </span>
      )}
    </li>
  );
}
