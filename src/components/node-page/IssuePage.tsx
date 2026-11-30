/**
 * issue のページ（docs/architecture.md 6.5）：実験のページより短い。見出し・内容・どこで思いついたか・
 * この issue から生やした実験・操作（この issue から実験を作る／解決として閉じる／見送りとして閉じる／開き直す）。
 * 予測・条件・結果・予測とのズレ・考察の欄は出さない（issue は実験ではない）。
 */
import type { TreeModel } from "../../lib/tree";
import type { ExperimentNode, IssueStatePatch, NodeMetaPatch } from "../../lib/types";
import { startCreateExperiment, useCreateFlowStore } from "../../state/createFlowStore";
import { closeCard, openCard, revealInFinder, runSave } from "../../state/projectActions";
import { STATUS_LABELS, formatDate, issueStateText, sectionFieldId } from "../ui/format";
import { OrphanNotes } from "./OrphanNotes";
import { PageRow } from "./PageRow";
import { PenField } from "./PenField";
import { TitleInput } from "./TitleInput";

export interface IssuePageProps {
  node: ExperimentNode;
  parent: ExperimentNode | null;
  tree: TreeModel;
  saveMeta: (patch: NodeMetaPatch) => Promise<void>;
  saveBody: (value: string) => Promise<void>;
}

type IssueState = "open" | "completed" | "not_planned";

function stateOf(node: ExperimentNode): IssueState {
  if (node.meta.status !== "closed") return "open";
  return node.meta.closeReason === "not_planned" ? "not_planned" : "completed";
}

interface IssueHeaderProps {
  node: ExperimentNode;
  saveMeta: (patch: NodeMetaPatch) => Promise<void>;
}

function IssueHeader({ node, saveMeta }: IssueHeaderProps) {
  const state = stateOf(node);
  return (
    <header className="node-header node-header--issue">
      <div className="node-header__line">
        <span className="node-header__id">{node.id}</span>
        <span className="node-header__kind">issue</span>
        <span className={`issue-state issue-state--${state}`}>{issueStateText(state, node.meta.closedBy)}</span>
        {node.meta.closedAt ? <span className="node-header__date">{formatDate(node.meta.closedAt)} に閉じた</span> : null}
        <span className="node-header__date">{formatDate(node.meta.createdAt)} 作成</span>
        <span className="node-header__spacer" />
        <button type="button" className="btn btn--quiet" onClick={() => void revealInFinder(node.id)}>
          Finder で表示
        </button>
        <button type="button" className="btn btn--quiet node-header__close" onClick={() => void closeCard()} title="カードを閉じる（Esc）">
          閉じる
        </button>
      </div>
      <TitleInput title={node.meta.title} onSave={(title) => saveMeta({ title })} />
      <OrphanNotes field="title" />
    </header>
  );
}

interface SpawnedListProps {
  experiments: readonly ExperimentNode[];
  issueId: string;
}

function SpawnedList({ experiments, issueId }: SpawnedListProps) {
  if (experiments.length === 0) return <p className="page-row__quiet">まだ実験はありません。この issue から実験を作ると、ここに並びます。</p>;
  return (
    <ol className="spawned-list">
      {experiments.map((e) => (
        <li key={e.id} className={`spawned-list__item ${e.meta.status === "reviewed" ? "is-reviewed" : ""}`}>
          <button type="button" className="next-list__link" onClick={() => void openCard(e.id)}>
            <span className="next-list__id">{e.id}</span>
            <span className="next-list__title">{e.meta.title}</span>
          </button>
          <span className="spawned-list__status">{STATUS_LABELS[e.meta.status]}</span>
          {e.meta.closes ? <span className="spawned-list__closes">考察済みで #{issueId} を閉じる</span> : null}
        </li>
      ))}
    </ol>
  );
}

export function IssuePage({ node, parent, tree, saveMeta, saveBody }: IssuePageProps) {
  const preparing = useCreateFlowStore((s) => s.preparing);
  const state = stateOf(node);
  const experiments = (tree.byId.get(node.id)?.childIds ?? [])
    .map((id) => tree.byId.get(id)?.node)
    .filter((n): n is ExperimentNode => n !== undefined && n.meta.type === "experiment");
  const setState = (patch: IssueStatePatch) => void runSave(() => saveMeta({ issueState: patch }));

  return (
    <article className={`node-page node-page--issue ${state !== "open" ? "is-closed" : ""}`} aria-label={`${node.id} ${node.meta.title}`}>
      <IssueHeader node={node} saveMeta={saveMeta} />
      <PageRow label="内容" voice="pen" htmlFor={sectionFieldId("question")}>
        <PenField
          fieldId={sectionFieldId("question")}
          label="内容"
          remote={node.sections.question}
          onSave={saveBody}
          minRows={2}
          placeholder="やりたいこと・疑問。なぜそう思ったか。"
        />
      </PageRow>
      <PageRow label="思いついた所" voice="tool">
        {parent ? (
          <button type="button" className="next-list__link" onClick={() => void openCard(parent.id)}>
            <span className="next-list__id">{parent.id}</span>
            <span className="next-list__title">{parent.meta.title}</span>
          </button>
        ) : (
          <p className="page-row__quiet">どの実験にも属さない issue です。</p>
        )}
      </PageRow>
      <PageRow label="生やした実験" voice="tool" className="page-row--next">
        <SpawnedList experiments={experiments} issueId={node.id} />
        <div className="next-actions">
          <button type="button" className="btn btn--primary btn--create" disabled={preparing} onClick={() => void startCreateExperiment(node.id)}>
            この issue から実験を作る
          </button>
          {state === "open" ? (
            <>
              <button type="button" className="btn btn--quiet" onClick={() => setState({ status: "closed", reason: "completed" })}>
                解決として閉じる
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setState({ status: "closed", reason: "not_planned" })}>
                見送りとして閉じる
              </button>
            </>
          ) : (
            <button type="button" className="btn btn--quiet" onClick={() => setState({ status: "open" })}>
              開き直す
            </button>
          )}
        </div>
        {parent && parent.meta.type === "experiment" && parent.gate === "required" ? (
          <p className="next-actions__note">
            実験を作るときは、{parent.id} の考察を確かめます（issue を書いた実験のゲート）。
          </p>
        ) : null}
      </PageRow>
    </article>
  );
}
