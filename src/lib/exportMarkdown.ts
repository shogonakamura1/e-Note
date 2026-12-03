/**
 * ルート→選択ノードのパスを Markdown に書き出す。純粋関数のみ。
 * 実験の欄は画面と同じく meta.rows の順。決まった 7 つの欄はいつも出し（hidden は見ない）、欄の中は出るブロックを順に
 * （条件：差分 → 文章、結果：数値 → 文章）。足した欄は隠しておらず中身があるときだけ。実行の記録（run-notes.md）は出さない。
 */
import { diffConfigs } from "./configDiff";
import type { ConfigDiffEntry, ConfigDiffResult } from "./configDiff";
import { SKIP_TRIGGER_LABELS, hasActiveSkip } from "./debt";
import { showConfigBlock, showRunsBlock } from "./rowKinds";
import { formatMetric, summarizeRuns } from "./stats";
import type { RunsTable } from "./stats";
import { buildTree, nearestConfigAncestor, pathFromRoot } from "./tree";
import type { TreeModel } from "./tree";
import { DEFAULT_ROWS, type ExperimentNode, type PredictionState, type ProjectSnapshot, type RowKey } from "./types";

export interface ExportOptions {
  /** 書き出し日時。テストで固定するために渡せる。省略時は現在時刻。 */
  exportedAt?: Date;
}

const BLANK = "（未記入）";
const NO_VALUE = "—";

const PREDICTION_NOTES: Record<PredictionState, string | null> = {
  open: null,
  locked: null,
  missing: "（予測なしで結果が入った）",
  late: "（後付け）",
  tampered: "（ロック後に変更あり）",
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatNow(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** ISO 文字列の日付部分（タイムゾーン変換はしない）。 */
function dateOnly(iso: string | null): string {
  return iso === null ? "不明" : iso.slice(0, 10);
}

/** ISO 文字列の「YYYY-MM-DD HH:mm」部分。 */
function dateMinute(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}

function bodyOrBlank(text: string): string {
  return text.trim() === "" ? BLANK : text.trim();
}

function indentBlock(text: string): string {
  return text
    .split("\n")
    .map((row) => `  ${row}`)
    .join("\n");
}

function fenced(info: string, rows: readonly string[]): string {
  return indentBlock(["```" + info, ...rows, "```"].join("\n"));
}

function entryHeader(entry: ConfigDiffEntry, verb: string): string {
  const env = entry.keyClass === "env" ? "[env] " : "";
  return `- ${env}${verb} \`${entry.key}\``;
}

function ignoredSuffix(entry: ConfigDiffEntry): string {
  return entry.keyClass === "ignored" ? "（対照チェック対象外）" : "";
}

function diffLineText(line: { kind: string; text: string }): string {
  const mark = line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " ";
  return `${mark}${line.text}`;
}

function renderValueEntry(entry: ConfigDiffEntry, verb: string, text: string): string {
  const header = entryHeader(entry, verb);
  const suffix = ignoredSuffix(entry);
  if (text.includes("\n")) {
    return `${header}:${suffix}\n${fenced("", text.replace(/\n$/, "").split("\n"))}`;
  }
  return `${header}: ${text}${suffix}`;
}

function renderEntry(entry: ConfigDiffEntry): string {
  const oldText = entry.oldText ?? "";
  const newText = entry.newText ?? "";
  if (entry.kind === "added") return renderValueEntry(entry, "追加", newText);
  if (entry.kind === "removed") return renderValueEntry(entry, "削除", oldText);
  if (entry.lines !== null) {
    const header = `${entryHeader(entry, "変更")}:${ignoredSuffix(entry)}`;
    return `${header}\n${fenced("diff", entry.lines.map(diffLineText))}`;
  }
  return `${entryHeader(entry, "変更")}: ${oldText} → ${newText}${ignoredSuffix(entry)}`;
}

function controlCheckLine(diff: ConfigDiffResult, reason: string | null): string {
  const why = reason === null || reason.trim() === "" ? "理由なし" : `理由: ${reason.trim()}`;
  return `- 対照チェック: 変更 ${diff.countedChangeCount} キー（${why}）`;
}

function renderDiffBody(node: ExperimentNode, parent: ExperimentNode, snapshot: ProjectSnapshot): string {
  const rows: string[] = [];
  if (node.configError !== null) rows.push(`- config.yaml を読めません: ${node.configError}`);
  const diff = diffConfigs(parent.config, node.config, snapshot.template);
  if (diff.changes.length === 0) rows.push("- 変更なし");
  rows.push(...diff.changes.map(renderEntry));
  if (diff.needsControlReason) rows.push(controlCheckLine(diff, node.meta.diffOverrideReason));
  return rows.join("\n");
}

/**
 * 「条件」の比較相手。画面（useProjectDerived）と同じく、いちばん近い祖先の実験か出発点（issue を飛ばす）。
 * 比べる相手が無ければ全文を出し、見出しで理由を言う。
 */
type ConditionsBase =
  | { kind: "diff"; base: ExperimentNode; heading: string }
  | { kind: "full"; heading: string };

function diffHeading(base: ExperimentNode, parentId: string | null): string {
  if (parentId !== base.id) return `条件（${base.id} との差分。issue #${parentId ?? ""} から）`;
  return base.meta.type === "start" ? `条件（出発点 ${base.id} との差分）` : `条件（親 ${base.id} との差分）`;
}

function conditionsBase(node: ExperimentNode, tree: TreeModel): ConditionsBase {
  const item = tree.byId.get(node.id);
  const baseId = nearestConfigAncestor(tree, node.id);
  const base = baseId === null ? undefined : tree.byId.get(baseId)?.node;
  if (base !== undefined) return { kind: "diff", base, heading: diffHeading(base, item?.parentId ?? null) };
  if (item?.parentId) return { kind: "full", heading: "条件（比べる実験が無いため全文）" };
  if (node.meta.parent !== null) return { kind: "full", heading: `条件（親 ${node.meta.parent} が解決できないため全文）` };
  return { kind: "full", heading: "条件（ルート）" };
}

/** config.yaml の全文（```yaml）。無ければその旨。 */
function fullConfig(heading: string, node: ExperimentNode): string {
  const raw = node.configRaw;
  const body = raw === null ? "（config.yaml なし）" : `\`\`\`yaml\n${raw.replace(/\n$/, "")}\n\`\`\``;
  return `### ${heading}\n${body}`;
}

function renderConditions(node: ExperimentNode, tree: TreeModel, snapshot: ProjectSnapshot): string {
  const base = conditionsBase(node, tree);
  if (base.kind === "full") return fullConfig(base.heading, node);
  return `### ${base.heading}\n${renderDiffBody(node, base.base, snapshot)}`;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|");
}

function runLabel(row: RunsTable["rows"][number]): string {
  if (row.error !== null) return `${row.run}（エラー: ${row.error}）`;
  return row.pending ? `${row.run}（結果待ち）` : row.run;
}

function renderRunsTable(table: RunsTable): string[] {
  const names = table.metricNames;
  const out = [
    `| ${["run", ...names].map(cell).join(" | ")} |`,
    `|---|${names.map(() => "---:").join("|")}|`,
  ];
  for (const row of table.rows) {
    const values = names.map((name) => {
      const value = row.values[name];
      return value === null || value === undefined ? NO_VALUE : formatMetric(value);
    });
    out.push(`| ${[cell(runLabel(row)), ...values].join(" | ")} |`);
  }
  if (table.summaries.some((summary) => summary.mean !== null)) {
    const cells = table.summaries.map((s) => {
      if (s.mean === null) return NO_VALUE;
      const mean = formatMetric(s.mean);
      return s.std === null ? mean : `${mean} ± ${formatMetric(s.std)}`;
    });
    out.push(`| ${["平均 ± std", ...cells].join(" | ")} |`);
  }
  return out;
}

/**
 * 結果の欄：数値のブロック（runs の表。出すかは rowKinds.ts）→ 文章のブロック（summary.md）。どちらも無ければ（結果なし）。
 */
function renderResults(node: ExperimentNode): string {
  const parts: string[] = [];
  if (showRunsBlock(node) && node.runs.length > 0) parts.push(renderRunsTable(summarizeRuns(node.runs)).join("\n"));
  if (node.summary !== null && node.summary.trim() !== "") {
    parts.push(demoteHeadings(node.summary.trim(), EMBEDDED_HEADING_LEVEL));
  }
  return `### 結果\n${parts.length === 0 ? "（結果なし）" : parts.join("\n\n")}`;
}

function renderPrediction(node: ExperimentNode): string {
  const rows: string[] = [];
  const lockedAt = node.meta.predictionLockedAt;
  if (node.predictionState === "locked") {
    rows.push(
      lockedAt === null ? "（予測ロック済み）" : `（予測ロック: ${dateMinute(lockedAt)}）`,
    );
  } else {
    const note = PREDICTION_NOTES[node.predictionState];
    if (note !== null) rows.push(note);
  }
  rows.push(bodyOrBlank(node.sections.prediction));
  return `### 予測\n${rows.join("\n")}`;
}

/** 判断（rationale）は見出しの下の 1 行（決まった欄なので、空でも（未記入）で出す）。 */
function renderHeader(node: ExperimentNode): string {
  const rows = [
    `## ${node.id} ${node.meta.title}`,
    "",
    `- 状態: ${node.meta.status} ／ 種別: ${node.meta.type} ／ 作成: ${dateOnly(node.meta.createdAt)}`,
    `- なぜやったか: ${node.meta.rationale?.trim() || BLANK}`,
  ];
  const skip = node.meta.skip;
  if (skip !== null && hasActiveSkip(node)) {
    rows.push(`- 考察スキップ中: ${skip.reason}（再通知: ${SKIP_TRIGGER_LABELS[skip.triggerType]}）`);
  }
  return rows.join("\n");
}

/** issue の状態の書き方（未解決／解決（0007）／見送り）。 */
export function issueStateLabel(node: ExperimentNode): string {
  if (node.meta.status !== "closed") return "未解決";
  if (node.meta.closeReason === "not_planned") return "見送り";
  return node.meta.closedBy ? `解決（${node.meta.closedBy}）` : "解決";
}

/** 経路上の issue は短く：見出し・状態・内容だけ。 */
function renderIssue(node: ExperimentNode): string {
  const closed = node.meta.closedAt ? ` ／ 閉じた日: ${dateOnly(node.meta.closedAt)}` : "";
  return [
    `## ${node.id} issue：${node.meta.title}`,
    "",
    `- 状態: ${issueStateLabel(node)} ／ 作成: ${dateOnly(node.meta.createdAt)}${closed}`,
    "",
    bodyOrBlank(node.sections.question),
  ].join("\n");
}

/** 経路上の出発点は短く：見出し・作成日・なぜここから始めるか・出発時の条件（全文）だけ。 */
function renderStart(node: ExperimentNode): string {
  return [
    `## ${node.id} 出発点：${node.meta.title}\n\n- 作成: ${dateOnly(node.meta.createdAt)}`,
    `### なぜここから始めるか\n${bodyOrBlank(node.sections.question)}`,
    fullConfig("条件（出発点）", node),
  ].join("\n\n");
}

const ROW_KEYS: ReadonlySet<string> = new Set<RowKey>([
  "rationale",
  "question",
  "prediction",
  "conditions",
  "results",
  "gap",
  "discussion",
]);

function isRowKey(row: string): row is RowKey {
  return ROW_KEYS.has(row);
}

/** 書き出す欄の並び。決まった欄は hidden に関係なく全部（rows に無ければ既定の位置に補う）、足した欄は隠していないもの。 */
function exportRows(node: ExperimentNode): string[] {
  const rows = node.meta.rows.filter((row) => isRowKey(row) || !node.meta.hidden.includes(row));
  for (const key of DEFAULT_ROWS) {
    if (rows.includes(key)) continue;
    // 既定の並びで直前にある欄のすぐ後。無ければ直後にある欄の前。それも無ければ最後
    const at = DEFAULT_ROWS.indexOf(key);
    const before = DEFAULT_ROWS.slice(0, at).reverse().find((row) => rows.includes(row));
    const after = DEFAULT_ROWS.slice(at + 1).find((row) => rows.includes(row));
    const index = before !== undefined ? rows.indexOf(before) + 1 : after !== undefined ? rows.indexOf(after) : rows.length;
    rows.splice(index, 0, key);
  }
  return rows;
}

/**
 * 条件の欄：差分のブロック（出すかは rowKinds.ts）→ 文章のブロック（`## 条件` に中身があるとき）。
 * どちらも無ければ（未記入）。
 */
function renderConditionsRow(node: ExperimentNode, tree: TreeModel, snapshot: ProjectSnapshot): string {
  const text = node.sections.conditions.trim();
  if (!showConfigBlock(node)) return `### 条件\n${bodyOrBlank(text)}`;
  const config = renderConditions(node, tree, snapshot);
  return text === "" ? config : `${config}\n\n${text}`;
}

/** 欄 1 つ分。判断（rationale）は見出しの下に出すので、ここでは何も出さない。足した欄は中身があるときだけ。 */
function renderRow(row: string, node: ExperimentNode, tree: TreeModel, snapshot: ProjectSnapshot): string | null {
  if (!isRowKey(row)) {
    const content = (node.sections.extra.find((item) => item.label === row)?.content ?? "").trim();
    return content === "" ? null : `### ${row}\n${content}`;
  }
  switch (row) {
    case "rationale":
      return null;
    case "question":
      return `### 問い\n${bodyOrBlank(node.sections.question)}`;
    case "prediction":
      return renderPrediction(node);
    case "conditions":
      return renderConditionsRow(node, tree, snapshot);
    case "results":
      return renderResults(node);
    case "gap":
      return `### 予測とのズレ\n${bodyOrBlank(node.sections.gap)}`;
    case "discussion":
      return `### 考察\n${bodyOrBlank(node.sections.discussion)}`;
  }
}

function renderNode(node: ExperimentNode, tree: TreeModel, snapshot: ProjectSnapshot): string {
  if (node.meta.type === "issue") return renderIssue(node);
  if (node.meta.type === "start") return renderStart(node);
  const rows = exportRows(node).flatMap((row) => renderRow(row, node, tree, snapshot) ?? []);
  return [renderHeader(node), ...rows].join("\n\n");
}

export function buildExportMarkdown(
  snapshot: ProjectSnapshot,
  targetId: string,
  options?: ExportOptions,
): string {
  const tree = buildTree(snapshot.nodes);
  const target = tree.byId.get(targetId);
  if (target === undefined) throw new Error(`ノード ${targetId} が見つかりません`);
  const pathIds = pathFromRoot(tree, targetId);
  const byId = new Map([...tree.byId].map(([id, item]) => [id, item.node]));
  const stamp = formatNow(options?.exportedAt ?? new Date());
  const sections = pathIds.flatMap((id) => {
    const node = byId.get(id);
    return node === undefined ? [] : [renderNode(node, tree, snapshot)];
  });
  const head = [
    `# ${snapshot.name}：${target.node.meta.title} までの判断過程`,
    `書き出し: ${stamp} ／ 経路: ${pathIds.join(" → ")}`,
  ].join("\n\n");
  return `${[head, ...sections].join("\n\n")}\n`;
}

/** 例: `llm-prompt-study_0003-temp-low.md` */
export function suggestExportFileName(snapshot: ProjectSnapshot, targetId: string): string {
  const node = snapshot.nodes.find((item) => item.id === targetId);
  const project = snapshot.name.replace(/[\\/:*?"<>|]/g, "-");
  return `${project}_${node?.dirName ?? targetId}.md`;
}

/** 埋め込む Markdown の最上位見出しをこのレベルに下げる（「### 結果」の下に入るため）。 */
const EMBEDDED_HEADING_LEVEL = 4;
const MAX_HEADING_LEVEL = 6;
const HEADING_LINE = /^(#{1,6})(\s.*)$/;
const FENCE_LINE = /^\s*(```|~~~)/;

/**
 * summary.md などを書き出しに埋め込むとき、文書全体の見出し階層を壊さないよう見出しを下げる。
 * コードブロックの中の `#` は触らない。
 */
export function demoteHeadings(markdown: string, topLevel: number): string {
  const lines = markdown.split("\n");
  const headingLevels = collectHeadingLevels(lines);
  if (headingLevels.length === 0) return markdown;
  const shift = topLevel - Math.min(...headingLevels);
  if (shift <= 0) return markdown;

  let inFence = false;
  return lines
    .map((line) => {
      if (FENCE_LINE.test(line)) {
        inFence = !inFence;
        return line;
      }
      const match = inFence ? null : HEADING_LINE.exec(line);
      if (match === null) return line;
      const level = Math.min(match[1].length + shift, MAX_HEADING_LEVEL);
      return `${"#".repeat(level)}${match[2]}`;
    })
    .join("\n");
}

function collectHeadingLevels(lines: readonly string[]): number[] {
  const levels: number[] = [];
  let inFence = false;
  for (const line of lines) {
    if (FENCE_LINE.test(line)) {
      inFence = !inFence;
      continue;
    }
    const match = inFence ? null : HEADING_LINE.exec(line);
    if (match !== null) levels.push(match[1].length);
  }
  return levels;
}
