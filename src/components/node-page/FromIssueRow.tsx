/**
 * issue から生やした実験の見出しの下：「#0006 <タイトル> から」（押すとその issue を開く）と、
 * 「この実験が考察済みになったら #0006 を閉じる」のチェック（closes、変えられる）。
 */
import type { ExperimentNode, NodeMetaPatch } from "../../lib/types";
import { openCard, runSave } from "../../state/projectActions";
import { issueStateText } from "../ui/format";

export interface FromIssueRowProps {
  node: ExperimentNode;
  issue: ExperimentNode;
  saveMeta: (patch: NodeMetaPatch) => Promise<void>;
}

export function FromIssueRow({ node, issue, saveMeta }: FromIssueRowProps) {
  const state = issue.meta.status !== "closed" ? "open" : issue.meta.closeReason === "not_planned" ? "not_planned" : "completed";
  return (
    <div className="from-issue">
      <button type="button" className="from-issue__link" onClick={() => void openCard(issue.id)}>
        <span className="from-issue__id">#{issue.id}</span>
        <span className="from-issue__title">{issue.meta.title}</span>
        <span className="from-issue__suffix">から</span>
      </button>
      <span className="from-issue__state">{issueStateText(state, issue.meta.closedBy)}</span>
      <label className="check-line from-issue__closes">
        <input
          type="checkbox"
          checked={node.meta.closes}
          onChange={(e) => void runSave(() => saveMeta({ closes: e.target.checked }))}
        />
        この実験が考察済みになったら #{issue.id} を閉じる
      </label>
    </div>
  );
}
