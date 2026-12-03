/**
 * ノードのページ（方眼紙）。実験は、ノードの欄の並び（meta.rows。消した欄は出さない）の順に：
 * 判断 → 問い → 予測 → 条件 → 結果の境界線 → 結果 → 予測とのズレ → 考察（既定）と、足した欄。最後に消した欄とこの先。
 * 欄ごとに、触れたときだけ操作（種類・消す・下に欄を足す）が出る。docs/architecture.md 6.5。
 *
 * ノードやプロジェクトが変わったら key で丸ごと作り直し、各欄の下書きを持ち越さない（切り替え前に保存は済ませている）。
 * 保存は、このページを描いた時点のプロジェクト（root）宛てに送る。切り替えの瞬間に残っていた保存が
 * 別プロジェクトの同じ id のノードへ届かないようにするため。
 */
import { Fragment, useMemo } from "react";
import type { ReactNode } from "react";
import { api } from "../../lib/api";
import type { ExperimentNode, NodeLayout, NodeMetaPatch, ProjectSnapshot, SectionKey } from "../../lib/types";
import { deriveProject } from "../../hooks/useProjectDerived";
import { runSave } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { ConfigRow } from "../config-diff/ConfigRow";
import { ROW_LABELS, SECTION_LABELS, extraFieldId, sectionFieldId } from "../ui/format";
import { NextRow } from "./NextRow";
import { NodeHeader } from "./NodeHeader";
import { PageRow } from "./PageRow";
import { PenField } from "./PenField";
import { PredictionRow } from "./PredictionRow";
import { RationaleRow } from "./RationaleRow";
import { ResultsBoundary, ResultsRow } from "./results/ResultsSection";
import { isBuiltinRow, restoreRow } from "./rows/layoutEdit";
import { RowTools } from "./rows/RowTools";
import { FromIssueRow } from "./FromIssueRow";
import { IssuePage } from "./IssuePage";
import { StartPage } from "./StartPage";
import { NodePageContext } from "./nodePageContext";
import { SkipBand } from "./SkipBand";

export interface NodePageProps {
  snapshot: ProjectSnapshot;
  node: ExperimentNode;
}

const apply = (snapshot: ProjectSnapshot) => useProjectStore.getState().applySnapshot(snapshot);

function useSavers(root: string, nodeId: string) {
  return useMemo(
    () => ({
      section: (section: SectionKey | (string & {})) => async (value: string) =>
        apply(await api.saveSection(root, nodeId, section, value)),
      meta: async (patch: NodeMetaPatch) => apply(await api.updateNodeMeta(root, nodeId, patch)),
      summary: async (content: string) => apply(await api.saveSummary(root, nodeId, content)),
      config: async (content: string) => apply(await api.saveConfig(root, nodeId, content)),
    }),
    [root, nodeId],
  );
}

interface TextRowProps {
  label: string;
  fieldId: string;
  remote: string;
  onSave: (value: string) => Promise<void>;
  note?: string;
  tools: ReactNode;
}

/** 文章を書く欄（人の声）。 */
function TextRow({ label, fieldId, remote, onSave, note, tools }: TextRowProps) {
  return (
    <PageRow label={label} voice="pen" note={note} htmlFor={fieldId} tools={tools}>
      <PenField fieldId={fieldId} label={label} remote={remote} onSave={onSave} />
    </PageRow>
  );
}

interface HiddenRowsProps {
  layout: NodeLayout;
  onChange: (layout: NodeLayout) => void;
}

/** 消した欄。押すと戻す。 */
function HiddenRows({ layout, onChange }: HiddenRowsProps) {
  if (layout.hidden.length === 0) return null;
  return (
    <div className="hidden-rows" role="group" aria-label="消した欄">
      <span className="hidden-rows__label">消した欄</span>
      {layout.hidden.map((row) => (
        <button key={row} type="button" className="hidden-rows__item" title="押すと戻す" onClick={() => onChange(restoreRow(layout, row))}>
          {isBuiltinRow(row) ? ROW_LABELS[row] : row}
        </button>
      ))}
    </div>
  );
}

export function NodePage({ snapshot, node }: NodePageProps) {
  const pageInfo = useMemo(() => ({ root: snapshot.root, nodeId: node.id }), [snapshot.root, node.id]);
  const save = useSavers(snapshot.root, node.id);
  const { tree, byId } = deriveProject(snapshot);
  const treeNode = tree.byId.get(node.id);
  const parent = treeNode?.parentId ? (byId.get(treeNode.parentId) ?? null) : null;
  return (
    <NodePageContext.Provider value={pageInfo}>
      {node.meta.type === "issue" ? (
        <IssuePage node={node} parent={parent} tree={tree} saveMeta={save.meta} saveBody={save.section("question")} />
      ) : node.meta.type === "start" ? (
        <StartPage
          snapshot={snapshot}
          node={node}
          tree={tree}
          saveMeta={save.meta}
          saveBody={save.section("question")}
          saveConfig={save.config}
        />
      ) : (
        <ExperimentPage snapshot={snapshot} node={node} save={save} />
      )}
    </NodePageContext.Provider>
  );
}

interface ExperimentPageProps {
  snapshot: ProjectSnapshot;
  node: ExperimentNode;
  save: ReturnType<typeof useSavers>;
}

function ExperimentPage({ snapshot, node, save }: ExperimentPageProps) {
  const { tree, byId, diffs, diffBase } = deriveProject(snapshot);
  const treeNode = tree.byId.get(node.id);
  const parent = treeNode?.parentId ? (byId.get(treeNode.parentId) ?? null) : null;
  const baseId = diffBase.get(node.id) ?? null;
  const base = baseId === null ? null : (byId.get(baseId) ?? null);
  const issue = parent?.meta.type === "issue" ? parent : null;
  const afterNote = node.hasResults ? undefined : "結果が入ってから";
  const layout: NodeLayout = { rows: node.meta.rows, hidden: node.meta.hidden, kinds: node.meta.kinds };
  const changeLayout = (next: NodeLayout) => void runSave(() => save.meta({ layout: next }));
  const visible = layout.rows.filter((row) => !layout.hidden.includes(row));
  // 結果の境界線は結果の欄の上。結果の欄を消していれば、予測とのズレの上
  const boundaryBefore = visible.includes("results") ? "results" : "gap";
  const tools = (row: string, content = "") => <RowTools row={row} layout={layout} content={content} onChange={changeLayout} />;

  const renderRow = (row: string): ReactNode => {
    switch (row) {
      case "rationale":
        return (
          <RationaleRow
            node={node}
            parent={parent}
            isOrphan={treeNode?.isOrphan ?? false}
            onSave={(v) => save.meta({ rationale: v })}
            tools={tools(row)}
          />
        );
      case "question":
      case "gap":
      case "discussion":
        return (
          <TextRow
            label={SECTION_LABELS[row]}
            fieldId={sectionFieldId(row)}
            remote={node.sections[row]}
            onSave={save.section(row)}
            note={row === "question" ? undefined : afterNote}
            tools={tools(row)}
          />
        );
      case "prediction":
        return <PredictionRow node={node} onSave={save.section("prediction")} tools={tools(row)} />;
      case "conditions":
        return layout.kinds.conditions === "config" ? (
          <ConfigRow
            node={node}
            base={base}
            viaIssue={issue && base ? issue.id : null}
            diff={diffs.get(node.id) ?? null}
            template={snapshot.template}
            onSaveConfig={save.config}
            onSaveReason={(v) => save.meta({ diffOverrideReason: v })}
            tools={tools(row)}
          />
        ) : (
          <TextRow
            label={SECTION_LABELS.conditions}
            fieldId={sectionFieldId("conditions")}
            remote={node.sections.conditions}
            onSave={save.section("conditions")}
            tools={tools(row)}
          />
        );
      case "results":
        return <ResultsRow node={node} base={base} onSaveSummary={save.summary} kind={layout.kinds.results} tools={tools(row)} />;
      default: {
        const index = node.sections.extra.findIndex((e) => e.label === row);
        const content = index < 0 ? "" : node.sections.extra[index].content;
        return (
          <TextRow
            label={row}
            fieldId={extraFieldId(index < 0 ? layout.rows.indexOf(row) : index)}
            remote={content}
            onSave={save.section(row)}
            tools={tools(row, content)}
          />
        );
      }
    }
  };

  return (
    <article className="node-page" aria-label={`${node.id} ${node.meta.title}`}>
      <NodeHeader node={node} saveMeta={save.meta} />
      {issue ? <FromIssueRow node={node} issue={issue} saveMeta={save.meta} /> : null}
      <SkipBand node={node} />
      {visible.map((row) => (
        <Fragment key={row}>
          {row === boundaryBefore ? <ResultsBoundary node={node} /> : null}
          {renderRow(row)}
        </Fragment>
      ))}
      <HiddenRows layout={layout} onChange={changeLayout} />
      <NextRow node={node} tree={tree} />
    </article>
  );
}
