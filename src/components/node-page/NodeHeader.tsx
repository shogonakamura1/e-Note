/** 実験のページの見出し：id、タイトル（その場で編集）、種別、ステータス、issue を書く、Finder で表示、削除、閉じる。 */
import type { ExperimentNode, NodeMetaPatch } from "../../lib/types";
import { startWriteIssue, useCreateFlowStore } from "../../state/createFlowStore";
import { closeCard, revealInFinder, runSave } from "../../state/projectActions";
import { formatDate } from "../ui/format";
import { StatusTrack } from "./StatusTrack";
import { OrphanNotes } from "./OrphanNotes";
import { TitleInput } from "./TitleInput";
import { DeleteNodeButton } from "./DeleteNodeButton";

export interface NodeHeaderProps {
  node: ExperimentNode;
  saveMeta: (patch: NodeMetaPatch) => Promise<void>;
}

export function NodeHeader({ node, saveMeta }: NodeHeaderProps) {
  const preparing = useCreateFlowStore((s) => s.preparing);
  return (
    <header className="node-header">
      <div className="node-header__line">
        <span className="node-header__id">{node.id}</span>
        <span className="node-header__kind">実験</span>
        <span className="node-header__dir" title={`nodes/${node.dirName}`}>
          {node.dirName}
        </span>
        <span className="node-header__date">{formatDate(node.meta.createdAt)} 作成</span>
        <span className="node-header__spacer" />
        <button
          type="button"
          className="btn btn--quiet"
          disabled={preparing}
          title="思いついたことを書き留める"
          onClick={() => void startWriteIssue(node.id)}
        >
          issue を書く
        </button>
        <button type="button" className="btn btn--quiet" onClick={() => void revealInFinder(node.id)}>
          Finder で表示
        </button>
        <DeleteNodeButton node={node} />
        <button type="button" className="btn btn--quiet node-header__close" onClick={() => void closeCard()} title="カードを閉じる（Esc）">
          閉じる
        </button>
      </div>
      <TitleInput title={node.meta.title} onSave={(title) => saveMeta({ title })} />
      <OrphanNotes field="title" />
      <StatusTrack
        status={node.meta.status}
        hasResults={node.hasResults}
        onChange={(status) => void runSave(() => saveMeta({ status }))}
      />
    </header>
  );
}
