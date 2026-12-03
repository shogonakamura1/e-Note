/**
 * 閉じたカード（概要）に出す値を組み立てる。判定は lib の結果（diff・集計・負債）をそのまま使い、
 * ここでは「何を何行まで出すか」だけを決める。docs/architecture.md 6.4。
 */
import { flattenConfig, formatConfigValue, type ConfigDiffEntry, type ConfigDiffResult, type KeyClass } from "../../lib/configDiff";
import { hasActiveSkip, missingReflection } from "../../lib/debt";
import { showConfigBlock, showRunsBlock } from "../../lib/rowKinds";
import { formatMetric, summarizeRuns } from "../../lib/stats";
import type { ConfigTemplate, ExperimentNode } from "../../lib/types";
import { shortKey } from "../ui/format";

/** 閉じたカードに出す条件の行数。 */
export const SUMMARY_CONDITION_ROWS = 3;

export interface SummaryRow {
  /** 表示するキー（diff は末尾だけ、ルートの required はそのまま）。 */
  key: string;
  fullKey: string;
  text: string;
  keyClass: KeyClass;
  kind: ConfigDiffEntry["kind"] | "value";
}

export interface SummaryConditions {
  /**
   * diff: 比較相手の実験から変えたキー ／ required: ルートの必須キー ／ text: 条件を文章で書いた実験（text に先頭の数行）
   * ／ none: 出さない（issue・条件の欄を消した実験）
   */
  mode: "diff" | "required" | "text" | "none";
  /** mode が text のときだけ。 */
  text?: string;
  rows: SummaryRow[];
  /** 出しきれなかった行数。 */
  more: number;
  /** 2 キー以上変えて理由が無い。 */
  caution: boolean;
}

export interface SummaryResult {
  metric: string;
  value: string;
  runs: number;
}

export type SummaryMark =
  | { kind: "locked"; date: string | null }
  | { kind: "missing" }
  | { kind: "late" }
  | { kind: "tampered" }
  | { kind: "reflection" }
  | { kind: "debt" };

export interface IssueSummary {
  /** open＝未解決、completed＝解決、not_planned＝見送り。 */
  state: "open" | "completed" | "not_planned";
  /** 自動で閉じた実験の id。 */
  closedBy: string | null;
  /** この issue から生やした実験の数と、そのうち考察済みの数。 */
  spawned: { total: number; reviewed: number };
}

export interface StartSummary {
  /** この出発点から始めた実験の数と、そのうち考察済みの数。 */
  experiments: { total: number; reviewed: number };
}

export interface CardSummaryContext {
  /** 表示上の親。 */
  parent: ExperimentNode | null;
  /** 表示上の子。 */
  children: readonly ExperimentNode[];
}

export interface CardSummary {
  conditions: SummaryConditions;
  /** issue のときだけ。 */
  issue: IssueSummary | null;
  /** 出発点のときだけ。 */
  start: StartSummary | null;
  /** issue から生やした実験のときだけ。 */
  fromIssue: { id: string; closes: boolean } | null;
  question: string;
  result: SummaryResult | null;
  /** 結果を文章で書く実験（結果の欄の種類がテキスト）の、summary.md の先頭。 */
  textResult: string | null;
  marks: SummaryMark[];
}

/** 先頭の n 行（空行を除く）。 */
function firstLines(text: string, n: number): string {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .slice(0, n)
    .join("\n");
}

function diffText(entry: ConfigDiffEntry): string {
  if (entry.kind === "removed") return `${entry.oldText ?? ""}（削除）`;
  if (entry.kind === "added") return `${entry.newText ?? ""}（追加）`;
  if (entry.lines) return "長文を変更";
  return `${entry.oldText ?? ""} → ${entry.newText ?? ""}`;
}

function diffConditions(node: ExperimentNode, diff: ConfigDiffResult): SummaryConditions {
  const shown = diff.changes.filter((c) => c.keyClass !== "ignored");
  const reasonMissing = (node.meta.diffOverrideReason ?? "").trim() === "";
  return {
    mode: "diff",
    rows: shown.slice(0, SUMMARY_CONDITION_ROWS).map((c) => ({
      key: shortKey(c.key),
      fullKey: c.key,
      text: diffText(c),
      keyClass: c.keyClass,
      kind: c.kind,
    })),
    more: Math.max(0, shown.length - SUMMARY_CONDITION_ROWS),
    caution: diff.needsControlReason && reasonMissing,
  };
}

function requiredConditions(node: ExperimentNode, template: ConfigTemplate): SummaryConditions {
  const leaves = new Map(flattenConfig(node.config));
  const rows = template.required.map((key): SummaryRow => {
    const value = leaves.get(key);
    const text = value === undefined || value === null || value === "" ? "（空）" : formatConfigValue(value);
    return { key: shortKey(key), fullKey: key, text, keyClass: "normal", kind: "value" };
  });
  return {
    mode: "required",
    rows: rows.slice(0, SUMMARY_CONDITION_ROWS),
    more: Math.max(0, rows.length - SUMMARY_CONDITION_ROWS),
    caution: false,
  };
}

function summarizeResult(node: ExperimentNode): SummaryResult | null {
  if (!node.hasResults) return null;
  const table = summarizeRuns(node.runs);
  const first = table.summaries.find((s) => s.mean !== null);
  if (!first || first.mean === null) return null;
  const std = first.std === null ? "" : ` ± ${formatMetric(first.std)}`;
  return { metric: first.name, value: `${formatMetric(first.mean)}${std}`, runs: first.count };
}

function marksOf(node: ExperimentNode): SummaryMark[] {
  const marks: SummaryMark[] = [];
  const state = node.predictionState;
  if (state === "locked") marks.push({ kind: "locked", date: node.meta.predictionLockedAt });
  if (state === "missing" || state === "late" || state === "tampered") marks.push({ kind: state });
  // 考察負債（スキップ中）は「考察まだ」を含むので、両方は出さない
  if (hasActiveSkip(node)) marks.push({ kind: "debt" });
  else if (node.meta.type === "experiment" && node.hasResults && missingReflection(node).length > 0) {
    marks.push({ kind: "reflection" });
  }
  return marks;
}

function issueSummary(node: ExperimentNode, children: readonly ExperimentNode[]): IssueSummary {
  const experiments = children.filter((c) => c.meta.type === "experiment");
  const state = node.meta.status !== "closed" ? "open" : node.meta.closeReason === "not_planned" ? "not_planned" : "completed";
  return {
    state,
    closedBy: node.meta.closedBy,
    spawned: { total: experiments.length, reviewed: experiments.filter((c) => c.meta.status === "reviewed").length },
  };
}

const NO_CONTEXT: CardSummaryContext = { parent: null, children: [] };

export function buildCardSummary(
  node: ExperimentNode,
  diff: ConfigDiffResult | null,
  template: ConfigTemplate,
  context: CardSummaryContext = NO_CONTEXT,
): CardSummary {
  const isIssue = node.meta.type === "issue";
  const isStart = node.meta.type === "start";
  const experiments = context.children.filter((c) => c.meta.type === "experiment");
  // 条件・結果は、ページに出ているブロックに合わせる（条件の差分が無ければ文章、結果の数値が無ければ文章）
  const isExperiment = node.meta.type === "experiment";
  const configShown = !isExperiment || showConfigBlock(node);
  const runsShown = !isExperiment || showRunsBlock(node);
  const conditionsText = firstLines(node.sections.conditions, 2);
  const conditions: SummaryConditions = isIssue
    ? { mode: "none", rows: [], more: 0, caution: false }
    : configShown
      ? diff
        ? diffConditions(node, diff)
        : requiredConditions(node, template)
      : conditionsText !== ""
        ? { mode: "text", text: conditionsText, rows: [], more: 0, caution: false }
        : { mode: "none", rows: [], more: 0, caution: false };
  const fromIssue =
    !isIssue && context.parent?.meta.type === "issue" ? { id: context.parent.id, closes: node.meta.closes } : null;
  return {
    conditions,
    issue: isIssue ? issueSummary(node, context.children) : null,
    start: isStart
      ? { experiments: { total: experiments.length, reviewed: experiments.filter((c) => c.meta.status === "reviewed").length } }
      : null,
    fromIssue,
    question: node.sections.question.trim(),
    result: isIssue || isStart || !runsShown ? null : summarizeResult(node),
    textResult: isExperiment && !runsShown ? firstLines(node.summary ?? "", 1) || null : null,
    marks: isIssue || isStart ? [] : marksOf(node),
  };
}
