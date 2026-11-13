/** ページの見出し：id、タイトル（その場で編集）、種別、ステータス、Finder で表示。 */
import type { ExperimentNode, NodeMetaPatch } from "../../lib/types";
import { revealInFinder, runSave } from "../../state/projectActions";
import { formatDate } from "../ui/format";
import { StatusTrack } from "./StatusTrack";
import { TitleInput } from "./TitleInput";

export interface NodeHeaderProps {
  node: ExperimentNode;
  saveMeta: (patch: NodeMetaPatch) => Promise<void>;
}

export function NodeHeader({ node, saveMeta }: NodeHeaderProps) {
  const isQuestion = node.meta.type === "question";
  return (
    <header className={`node-header ${isQuestion ? "node-header--question" : ""}`}>
      <div className="node-header__line">
        <span className="node-header__id">{node.id}</span>
        <span className="node-header__kind">{isQuestion ? "未解決の疑問" : "実験"}</span>
        <span className="node-header__dir" title={`nodes/${node.dirName}`}>
          {node.dirName}
        </span>
        <span className="node-header__date">{formatDate(node.meta.createdAt)} 作成</span>
        <span className="node-header__spacer" />
        {isQuestion ? (
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => void runSave(() => saveMeta({ nodeType: "experiment" }))}
          >
            実験にする
          </button>
        ) : null}
        <button type="button" className="btn btn--quiet" onClick={() => void revealInFinder(node.id)}>
          Finder で表示
        </button>
      </div>
      <TitleInput title={node.meta.title} onSave={(title) => saveMeta({ title })} />
      {isQuestion ? null : (
        <StatusTrack
          status={node.meta.status}
          hasResults={node.hasResults}
          onChange={(status) => void runSave(() => saveMeta({ status }))}
        />
      )}
    </header>
  );
}
