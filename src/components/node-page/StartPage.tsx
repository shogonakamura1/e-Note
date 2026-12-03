/**
 * 出発点のページ（docs/architecture.md 6.5）：見出し・なぜここから始めるか・条件（出発時の config.yaml）・この先。
 * 実験ではないので、予測・結果・予測とのズレ・考察の欄は出さない。ゲートも無い。
 */
import type { TreeModel } from "../../lib/tree";
import type { ExperimentNode, NodeMetaPatch, ProjectSnapshot } from "../../lib/types";
import { startCreateExperiment, useCreateFlowStore } from "../../state/createFlowStore";
import { closeCard, openCard, revealInFinder } from "../../state/projectActions";
import { ConfigRow } from "../config-diff/ConfigRow";
import { STATUS_LABELS, formatDate, sectionFieldId } from "../ui/format";
import { OrphanNotes } from "./OrphanNotes";
import { PageRow } from "./PageRow";
import { PenField } from "./PenField";
import { TitleInput } from "./TitleInput";
import { DeleteNodeButton } from "./DeleteNodeButton";

export interface StartPageProps {
  snapshot: ProjectSnapshot;
  node: ExperimentNode;
  tree: TreeModel;
  saveMeta: (patch: NodeMetaPatch) => Promise<void>;
  saveBody: (value: string) => Promise<void>;
  saveConfig: (content: string) => Promise<void>;
}

const noReason = async () => {};

function StartHeader({ node, saveMeta }: Pick<StartPageProps, "node" | "saveMeta">) {
  return (
    <header className="node-header node-header--start">
      <div className="node-header__line">
        <span className="node-header__id">{node.id}</span>
        <span className="node-header__kind">出発点</span>
        <span className="node-header__date">{formatDate(node.meta.createdAt)} 作成</span>
        <span className="node-header__spacer" />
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
    </header>
  );
}

function ExperimentList({ experiments }: { experiments: readonly ExperimentNode[] }) {
  if (experiments.length === 0) return <p className="page-row__quiet">まだ実験はありません。</p>;
  return (
    <ol className="spawned-list">
      {experiments.map((e) => (
        <li key={e.id} className={`spawned-list__item ${e.meta.status === "reviewed" ? "is-reviewed" : ""}`}>
          <button type="button" className="next-list__link" onClick={() => void openCard(e.id)}>
            <span className="next-list__id">{e.id}</span>
            <span className="next-list__title">{e.meta.title}</span>
          </button>
          <span className="spawned-list__status">{STATUS_LABELS[e.meta.status]}</span>
        </li>
      ))}
    </ol>
  );
}

export function StartPage({ snapshot, node, tree, saveMeta, saveBody, saveConfig }: StartPageProps) {
  const preparing = useCreateFlowStore((s) => s.preparing);
  const experiments = (tree.byId.get(node.id)?.childIds ?? [])
    .map((id) => tree.byId.get(id)?.node)
    .filter((n): n is ExperimentNode => n !== undefined && n.meta.type === "experiment");
  return (
    <article className="node-page node-page--start" aria-label={`${node.id} ${node.meta.title}`}>
      <StartHeader node={node} saveMeta={saveMeta} />
      <PageRow label="なぜここから始めるか" voice="pen" htmlFor={sectionFieldId("question")}>
        <PenField
          fieldId={sectionFieldId("question")}
          label="なぜここから始めるか"
          remote={node.sections.question}
          onSave={saveBody}
          minRows={3}
        />
      </PageRow>
      <ConfigRow
        node={node}
        base={null}
        viaIssue={null}
        diff={null}
        template={snapshot.template}
        onSaveConfig={saveConfig}
        onSaveReason={noReason}
      />
      <PageRow label="この先" voice="tool" className="page-row--next">
        <ExperimentList experiments={experiments} />
        <div className="next-actions">
          <button type="button" className="btn btn--primary btn--create" disabled={preparing} onClick={() => void startCreateExperiment(node.id)}>
            実験を作る
          </button>
        </div>
      </PageRow>
    </article>
  );
}
