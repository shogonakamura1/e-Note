/**
 * この先（実験のページ）：子ノードの一覧（id・タイトル・その rationale ＝ このノードから見た「次の判断」。
 * issue は「issue」と添える）と「実験を作る」「issue を書く」。
 */
import type { TreeModel } from "../../lib/tree";
import type { ExperimentNode } from "../../lib/types";
import { startCreateExperiment, startWriteIssue, useCreateFlowStore } from "../../state/createFlowStore";
import { openCard } from "../../state/projectActions";
import { PageRow } from "./PageRow";

export interface NextRowProps {
  node: ExperimentNode;
  tree: TreeModel;
}

export function NextRow({ node, tree }: NextRowProps) {
  const preparing = useCreateFlowStore((s) => s.preparing);
  const children = (tree.byId.get(node.id)?.childIds ?? [])
    .map((id) => tree.byId.get(id)?.node)
    .filter((n): n is ExperimentNode => n !== undefined);

  return (
    <PageRow label="この先" voice="tool" className="page-row--next">
      {children.length > 0 ? (
        <ol className="next-list">
          {children.map((child) => (
            <li key={child.id} className={`next-list__item ${child.meta.type === "issue" ? "is-issue" : ""}`}>
              <button type="button" className="next-list__link" onClick={() => void openCard(child.id)}>
                <span className="next-list__id">{child.id}</span>
                <span className="next-list__title">{child.meta.title}</span>
              </button>
              <p className="next-list__why">
                {child.meta.type === "issue"
                  ? child.sections.question.trim() || "（内容は書かれていません）"
                  : (child.meta.rationale ?? "（判断理由が書かれていません）")}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="page-row__quiet">まだ子ノードはありません。</p>
      )}
      <div className="next-actions">
        <button
          type="button"
          className="btn btn--primary btn--create"
          disabled={preparing}
          onClick={() => void startCreateExperiment(node.id)}
        >
          実験を作る
        </button>
        <button type="button" className="btn btn--quiet" disabled={preparing} onClick={() => void startWriteIssue(node.id)}>
          issue を書く
        </button>
        <span className="next-actions__note">
          {node.gate === "required" ? "このノードの考察がまだなので、実験を作る前に確認が入ります（issue はいつでも書けます）" : null}
        </span>
      </div>
    </PageRow>
  );
}
