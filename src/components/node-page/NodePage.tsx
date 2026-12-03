/**
 * ノードのページ（方眼紙）。実験の欄はいつも同じ：判断 → 問い → 予測 → 条件 → 結果の境界線 → 結果 → 予測とのズレ → 考察 → この先。
 * 欄の中身はブロック。最初は空で＋だけ。＋で足し（文章／条件の差分／数値の結果）、ブロックの右上の × で消す。docs/architecture.md 6.5。
 *
 * ノードやプロジェクトが変わったら key で丸ごと作り直し、各欄の下書きを持ち越さない（切り替え前に保存は済ませている）。
 * 保存は、このページを描いた時点のプロジェクト（root）宛てに送る。切り替えの瞬間に残っていた保存が
 * 別プロジェクトの同じ id のノードへ届かないようにするため。
 */
import { Fragment, useMemo } from "react";
import type { ReactNode } from "react";
import { api } from "../../lib/api";
import { DEFAULT_ROWS, type ExperimentNode, type NodeLayout, type NodeMetaPatch, type ProjectSnapshot, type SectionKey } from "../../lib/types";
import { showConfigBlock, showRunsBlock } from "../../lib/rowKinds";
import { deriveProject } from "../../hooks/useProjectDerived";
import { runSave } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { ConfigBlock } from "../config-diff/ConfigRow";
import { SECTION_LABELS, extraFieldId, sectionFieldId } from "../ui/format";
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
import { AddBlock, TEXT_BLOCK, TextBlock, useTextBlock, type BlockOption } from "./rows/Block";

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

const TEXT_ONLY: readonly BlockOption[] = TEXT_BLOCK;

interface TextRowProps {
  /** 欄のキー（足した欄はラベル）。 */
  row: string;
  label: string;
  fieldId: string;
  remote: string;
  onSave: (value: string) => Promise<void>;
  note?: string;
}

/** 文章の欄（人の声）。空なら＋だけ。文章のブロックは右上の × で消す（中身があれば一度たずねる）。 */
function TextRow({ row, label, fieldId, remote, onSave, note }: TextRowProps) {
  const block = useTextBlock(row, fieldId, remote);
  const hasContent = remote.trim() !== "";
  return (
    <PageRow label={label} voice="pen" note={note} htmlFor={block.show ? fieldId : undefined}>
      {block.show ? (
        <TextBlock
          label={label}
          hasContent={hasContent}
          onRemove={() => {
            block.hide();
            if (hasContent) void runSave(() => onSave(""));
          }}
        >
          <PenField fieldId={fieldId} label={label} remote={remote} onSave={onSave} />
        </TextBlock>
      ) : (
        <AddBlock label={label} row={row} options={TEXT_ONLY} onAdd={block.reveal} />
      )}
    </PageRow>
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
  const setKinds = (kinds: Partial<NodeLayout["kinds"]>) => void runSave(() => save.meta({ layout: { ...layout, kinds: { ...layout.kinds, ...kinds } } }));
  // 決まった欄はいつも出す。足した欄（以前の機能で作ったもの）は中身があるときだけ
  const rows = [...DEFAULT_ROWS, ...layout.rows.filter((r) => !isRowKey(r) && extraContent(node, r).trim() !== "")];

  const conditionsText = useTextBlock("conditions", sectionFieldId("conditions"), node.sections.conditions);
  const resultsText = useTextBlock("results", "field-summary", node.summary ?? "");
  const showConfig = showConfigBlock(node);
  const showRuns = showRunsBlock(node);

  const renderRow = (row: string): ReactNode => {
    switch (row) {
      case "rationale":
        return <RationaleRow node={node} parent={parent} isOrphan={treeNode?.isOrphan ?? false} onSave={(v) => save.meta({ rationale: v })} />;
      case "question":
      case "gap":
      case "discussion":
        return (
          <TextRow
            row={row}
            label={SECTION_LABELS[row]}
            fieldId={sectionFieldId(row)}
            remote={node.sections[row]}
            onSave={save.section(row)}
            note={row === "question" ? undefined : afterNote}
          />
        );
      case "prediction":
        return <PredictionRow node={node} onSave={save.section("prediction")} />;
      case "conditions": {
        const options = [
          ...(conditionsText.show ? [] : [{ value: "text", label: "テキスト" }]),
          ...(showConfig ? [] : [{ value: "config", label: "条件の差分（config.yaml）" }]),
        ];
        const diff = diffs.get(node.id) ?? null;
        const hasText = node.sections.conditions.trim() !== "";
        return (
          <PageRow label={SECTION_LABELS.conditions} voice="slip" note={showConfig && diff ? `変更 ${diff.countedChangeCount} キー` : null}>
            {showConfig ? (
              <ConfigBlock
                node={node}
                base={base}
                viaIssue={issue && base ? issue.id : null}
                diff={diff}
                template={snapshot.template}
                onSaveConfig={save.config}
                onSaveReason={(v) => save.meta({ diffOverrideReason: v })}
                onRemove={() => setKinds({ conditions: "none" })}
              />
            ) : null}
            {conditionsText.show ? (
              <TextBlock
                label={SECTION_LABELS.conditions}
                hasContent={hasText}
                onRemove={() => {
                  conditionsText.hide();
                  if (hasText) void runSave(() => save.section("conditions")(""));
                }}
              >
                <PenField fieldId={sectionFieldId("conditions")} label={SECTION_LABELS.conditions} remote={node.sections.conditions} onSave={save.section("conditions")} />
              </TextBlock>
            ) : null}
            <AddBlock
              label={SECTION_LABELS.conditions}
              row={row}
              options={options}
              onAdd={(value) => (value === "config" ? setKinds({ conditions: "config" }) : conditionsText.reveal())}
            />
          </PageRow>
        );
      }
      case "results": {
        const options = [
          ...(resultsText.show ? [] : [{ value: "text", label: "テキスト" }]),
          ...(showRuns ? [] : [{ value: "runs", label: "数値の結果（runs/）" }]),
        ];
        const hasSummary = (node.summary ?? "").trim() !== "";
        return (
          <ResultsRow
            node={node}
            base={base}
            onSaveSummary={save.summary}
            showRuns={showRuns}
            showText={resultsText.show}
            textEditing={resultsText.show && !hasSummary}
            onRemoveRuns={() => setKinds({ results: "text" })}
            onRemoveText={() => {
              resultsText.hide();
              if (hasSummary) void runSave(() => save.summary(""));
            }}
            add={<AddBlock label="結果" row={row} options={options} onAdd={(value) => (value === "runs" ? setKinds({ results: "runs" }) : resultsText.reveal())} />}
          />
        );
      }
      default:
        return (
          <TextRow
            row={row}
            label={row}
            fieldId={extraFieldId(layout.rows.indexOf(row))}
            remote={extraContent(node, row)}
            onSave={save.section(row)}
          />
        );
    }
  };

  return (
    <article className="node-page" aria-label={`${node.id} ${node.meta.title}`}>
      <NodeHeader node={node} saveMeta={save.meta} />
      {issue ? <FromIssueRow node={node} issue={issue} saveMeta={save.meta} /> : null}
      <SkipBand node={node} />
      {rows.map((row) => (
        <Fragment key={row}>
          {row === "results" ? <ResultsBoundary node={node} /> : null}
          {renderRow(row)}
        </Fragment>
      ))}
      <NextRow node={node} tree={tree} />
    </article>
  );
}

function extraContent(node: ExperimentNode, label: string): string {
  return node.sections.extra.find((e) => e.label === label)?.content ?? "";
}

function isRowKey(row: string): boolean {
  return (DEFAULT_ROWS as readonly string[]).includes(row);
}
