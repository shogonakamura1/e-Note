/** 規約の警告：issues があるときだけ出す。押すと一覧、ノードに結びつくものは選ぶとそのノードへ。 */
import type { ProjectIssue } from "../../lib/types";
import { selectNode } from "../../state/projectActions";
import { Popover } from "../ui/Popover";

export interface IssuesButtonProps {
  issues: readonly ProjectIssue[];
}

export function IssuesButton({ issues }: IssuesButtonProps) {
  if (issues.length === 0) return null;
  const errors = issues.filter((i) => i.severity === "error").length;
  return (
    <Popover
      align="end"
      buttonClassName="topbar__button issues-button"
      ariaLabel={`規約の警告 ${issues.length} 件`}
      panelClassName="menu menu--wide"
      label={
        <>
          <span className="issues-button__mark" aria-hidden="true" />
          規約 {issues.length}
        </>
      }
    >
      {(close) => (
        <>
          <p className="menu__heading">
            フォルダ規約に合っていないところ（{errors > 0 ? `読み込めなかったもの ${errors} 件を含む` : "読み込みはできています"}）
          </p>
          <ul className="menu__list">
            {issues.map((issue, i) => (
              <li key={`${issue.path}-${i}`}>
                <button
                  type="button"
                  className={`menu__item issue-item issue-item--${issue.severity}`}
                  disabled={issue.nodeId === null}
                  onClick={() => {
                    if (issue.nodeId === null) return;
                    close();
                    void selectNode(issue.nodeId);
                  }}
                >
                  <span className="issue-item__path">{issue.path}</span>
                  <span className="issue-item__message">
                    {issue.severity === "error" ? "読み込めません：" : ""}
                    {issue.message}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Popover>
  );
}
