/**
 * ノードのページ（方眼紙）。上から：見出し → 判断理由 → スキップの記録 → 問い → 予測 → 条件 →
 * 結果の境界線 → 結果 → 予測とのズレ → 考察 → この先。docs/architecture.md 6.5。
 *
 * ノードやプロジェクトが変わったら key で丸ごと作り直し、各欄の下書きを持ち越さない（切り替え前に保存は済ませている）。
 * 保存は、このページを描いた時点のプロジェクト（root）宛てに送る。切り替えの瞬間に残っていた保存が
 * 別プロジェクトの同じ id のノードへ届かないようにするため。
 */
import { useMemo } from "react";
import { api } from "../../lib/api";
import type { ExperimentNode, NodeMetaPatch, ProjectSnapshot, SectionKey } from "../../lib/types";
import { deriveProject } from "../../hooks/useProjectDerived";
import { summarizeRuns } from "../../lib/stats";
import { useProjectStore } from "../../state/projectStore";
import { ConfigRow } from "../config-diff/ConfigRow";
import { SECTION_LABELS, sectionFieldId } from "../ui/format";
import { RunGuide } from "./guide/RunGuide";
import { WritingAid } from "./guide/WritingAid";
import { NextRow } from "./NextRow";
import { NodeHeader } from "./NodeHeader";
import { PageRow } from "./PageRow";
import { PenField } from "./PenField";
import { PredictionRow } from "./PredictionRow";
import { RationaleRow } from "./RationaleRow";
import { ResultsBoundary, ResultsRow } from "./results/ResultsSection";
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
      section: (section: SectionKey) => async (value: string) =>
        apply(await api.saveSection(root, nodeId, section, value)),
      meta: async (patch: NodeMetaPatch) => apply(await api.updateNodeMeta(root, nodeId, patch)),
      summary: async (content: string) => apply(await api.saveSummary(root, nodeId, content)),
      config: async (content: string) => apply(await api.saveConfig(root, nodeId, content)),
    }),
    [root, nodeId],
  );
}

interface SectionRowProps {
  node: ExperimentNode;
  section: Exclude<SectionKey, "prediction">;
  onSave: (value: string) => Promise<void>;
  note?: string;
}

function SectionRow({ node, section, onSave, note }: SectionRowProps) {
  return (
    <PageRow label={SECTION_LABELS[section]} voice="pen" note={note} htmlFor={sectionFieldId(section)}>
      <PenField
        fieldId={sectionFieldId(section)}
        label={SECTION_LABELS[section]}
        remote={node.sections[section]}
        onSave={onSave}
        below={(value) => <WritingAid section={section} value={value} />}
      />
    </PageRow>
  );
}

/** 「実行のしかた」に使う指標名：比較相手に結果があればその指標、無ければプロジェクト全体の指標。 */
function useKnownMetricNames(base: ExperimentNode | null, projectMetricNames: readonly string[]): readonly string[] {
  const baseRuns = base !== null && base.hasResults ? base.runs : null;
  return useMemo(
    () => (baseRuns === null ? projectMetricNames : summarizeRuns(baseRuns).metricNames),
    [baseRuns, projectMetricNames],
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
  const { tree, byId, diffs, diffBase, metricNames, anyResults } = deriveProject(snapshot);
  const treeNode = tree.byId.get(node.id);
  const parent = treeNode?.parentId ? (byId.get(treeNode.parentId) ?? null) : null;
  const baseId = diffBase.get(node.id) ?? null;
  const base = baseId === null ? null : (byId.get(baseId) ?? null);
  const issue = parent?.meta.type === "issue" ? parent : null;
  const hasAfter = node.hasResults;
  const knownMetricNames = useKnownMetricNames(base, metricNames);

  return (
    <article className="node-page" aria-label={`${node.id} ${node.meta.title}`}>
      <NodeHeader node={node} saveMeta={save.meta} />
      {issue ? <FromIssueRow node={node} issue={issue} saveMeta={save.meta} /> : null}
      <RationaleRow node={node} parent={parent} isOrphan={treeNode?.isOrphan ?? false} onSave={(v) => save.meta({ rationale: v })} />
      <SkipBand node={node} />
      <SectionRow node={node} section="question" onSave={save.section("question")} />
      <PredictionRow node={node} onSave={save.section("prediction")} metricNames={metricNames} />
      <ConfigRow
        node={node}
        base={base}
        viaIssue={issue && base ? issue.id : null}
        diff={diffs.get(node.id) ?? null}
        template={snapshot.template}
        onSaveConfig={save.config}
        onSaveReason={(v) => save.meta({ diffOverrideReason: v })}
      />
      <ResultsBoundary node={node} />
      <ResultsRow
        node={node}
        base={base}
        onSaveSummary={save.summary}
        runGuide={
          <RunGuide
            root={snapshot.root}
            dirName={node.dirName}
            config={node.config}
            exampleKeys={snapshot.template.required}
            knownMetricNames={knownMetricNames}
            experimentsMd={snapshot.experimentsMd}
            defaultOpen={!anyResults}
          />
        }
      />
      <SectionRow
        node={node}
        section="gap"
        onSave={save.section("gap")}
        note={hasAfter ? undefined : "結果が入ってから"}
      />
      <SectionRow
        node={node}
        section="discussion"
        onSave={save.section("discussion")}
        note={hasAfter ? undefined : "結果が入ってから"}
      />
      <NextRow node={node} tree={tree} />
    </article>
  );
}
