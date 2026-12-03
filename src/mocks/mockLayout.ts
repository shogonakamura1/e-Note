/**
 * 実験のページの欄（rows / hidden / kinds）と足した欄の見出しをモックで扱う（2026-12-03）。
 * 本物は Rust（読むときの補い・layout の検証・見出しの判定）。ここは同じ規則を簡略に再現する。
 */
import {
  DEFAULT_KINDS,
  DEFAULT_ROWS,
  FIXED_ROWS,
  type JsonValue,
  type NodeLayout,
  type NodeSections,
  type NodeType,
  type RowKey,
  type RowKinds,
} from "../lib/types";
import { fail } from "./mockError";

const ROW_KEYS: ReadonlySet<string> = new Set<string>(DEFAULT_ROWS);

/** 決まった欄の名前（メッセージ用）。 */
const ROW_NAMES: Readonly<Record<RowKey, string>> = {
  rationale: "判断",
  question: "問い",
  prediction: "予測",
  conditions: "条件",
  results: "結果",
  gap: "予測とのズレ",
  discussion: "考察",
};

/** 本文の見出しとして読む決まった名前。足した欄の名前にできない。 */
const RESERVED_HEADINGS: readonly string[] = ["問い", "予測", "予測とのズレ", "考察", "条件"];

/** 本文の決まった見出し（どの種別でも読む）。 */
export const BUILTIN_HEADINGS: ReadonlyArray<readonly [string, "question" | "prediction" | "gap" | "discussion"]> = [
  ["## 問い", "question"],
  ["## 予測", "prediction"],
  ["## 予測とのズレ", "gap"],
  ["## 考察", "discussion"],
];

/** experiment だけが見出しとして読む `## 条件`。 */
export const CONDITIONS_HEADING = "## 条件";

export const MAX_ROW_LABEL_CHARS = 30;

export function isRowKey(row: string): row is RowKey {
  return ROW_KEYS.has(row);
}

export function isFixedRow(row: string): boolean {
  return (FIXED_ROWS as readonly string[]).includes(row);
}

export function defaultLayout(): NodeLayout {
  return { rows: [...DEFAULT_ROWS], hidden: [], kinds: { ...DEFAULT_KINDS } };
}

/** 並びの中の足した欄のラベル（並び順）。 */
export function customLabels(rows: readonly string[]): string[] {
  return rows.filter((row) => !isRowKey(row));
}

/** 足した欄の名前（前後の空白を除いたもの）が使えない理由。使えるなら null。taken は並びに先に出た名前。 */
export function labelProblem(label: string, taken: ReadonlySet<string>): string | null {
  if (label === "") return "欄の名前を書いてください。";
  if (/[\r\n]/.test(label)) return "欄の名前に改行は入れられません。";
  if ([...label].length > MAX_ROW_LABEL_CHARS) return `欄の名前は ${MAX_ROW_LABEL_CHARS} 文字までです。`;
  if (label.startsWith("#")) return "# で始まる名前は欄の名前にできません。";
  if (isRowKey(label) || RESERVED_HEADINGS.includes(label)) return `「${label}」は決まった欄と同じ名前なので使えません。`;
  if (taken.has(label)) return `「${label}」という欄がすでにあります。`;
  return null;
}

/** 消せない欄が無ければ既定の位置に補う：既定の並びで直前にある欄のすぐ後（無ければ直後にある欄の前、それも無ければ最後）。 */
function withFixedRows(rows: readonly string[]): string[] {
  const out = [...rows];
  for (const fixed of FIXED_ROWS) {
    if (out.includes(fixed)) continue;
    const at = DEFAULT_ROWS.indexOf(fixed);
    const before = DEFAULT_ROWS.slice(0, at).reverse().find((row) => out.includes(row));
    const after = DEFAULT_ROWS.slice(at + 1).find((row) => out.includes(row));
    const index = before !== undefined ? out.indexOf(before) + 1 : after !== undefined ? out.indexOf(after) : out.length;
    out.splice(index, 0, fixed);
  }
  return out;
}

function scalarText(value: JsonValue): string | null {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : null;
}

/** frontmatter の rows を読む：builtin の重複・不正なラベルは捨て、消せない欄を補う（本物は警告を出す）。 */
function readRows(value: JsonValue | undefined): string[] {
  if (!Array.isArray(value)) return [...DEFAULT_ROWS];
  const rows: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const row = scalarText(item);
    if (row === null || seen.has(row) || (!isRowKey(row) && labelProblem(row, seen) !== null)) continue;
    seen.add(row);
    rows.push(row);
  }
  return withFixedRows(rows);
}

/** hidden を読む：並びにあって消せる欄だけ（消せない欄・並びに無い欄は無視）。 */
function readHidden(value: JsonValue | undefined, rows: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const hidden: string[] = [];
  for (const item of value) {
    const row = scalarText(item);
    if (row !== null && rows.includes(row) && !isFixedRow(row) && !hidden.includes(row)) hidden.push(row);
  }
  return hidden;
}

function isConditionsKind(value: unknown): value is RowKinds["conditions"] {
  return value === "none" || value === "config" || value === "text";
}

function isResultsKind(value: unknown): value is RowKinds["results"] {
  return value === "none" || value === "runs" || value === "text";
}

/** kinds を読む：無い（今日より前のノード）・不正な値は既定（config / runs。本物は不正な値に警告を出す）。 */
function readKinds(value: JsonValue | undefined): RowKinds {
  const map = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    conditions: isConditionsKind(map.conditions) ? map.conditions : DEFAULT_KINDS.conditions,
    results: isResultsKind(map.results) ? map.results : DEFAULT_KINDS.results,
  };
}

/** node.md の frontmatter から欄の並びを読む。experiment 以外は既定。 */
export function readLayout(
  type: NodeType,
  fm: { rows?: JsonValue; hidden?: JsonValue; kinds?: JsonValue },
): NodeLayout {
  if (type !== "experiment") return defaultLayout();
  const rows = readRows(fm.rows);
  return { rows, hidden: readHidden(fm.hidden, rows), kinds: readKinds(fm.kinds) };
}

function validateRows(values: readonly string[]): string[] {
  const rows: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const row = String(value).trim();
    if (isRowKey(row) && seen.has(row)) fail("invalid_input", `「${ROW_NAMES[row]}」が並びに 2 回あります。`);
    const problem = isRowKey(row) ? null : labelProblem(row, seen);
    if (problem !== null) fail("invalid_input", problem);
    seen.add(row);
    rows.push(row);
  }
  if (FIXED_ROWS.some((row) => !seen.has(row))) {
    fail("invalid_input", "予測・予測とのズレ・考察は並びから外せません（ブレーキに使う欄です）。");
  }
  return rows;
}

function validateHidden(values: readonly string[], rows: readonly string[]): string[] {
  const hidden: string[] = [];
  for (const value of values) {
    const row = String(value).trim();
    if (isFixedRow(row)) fail("invalid_input", `「${ROW_NAMES[row as RowKey]}」は消せません（ブレーキに使う欄です）。`);
    if (!rows.includes(row)) fail("invalid_input", `消す欄「${row}」が並びにありません。`);
    if (!hidden.includes(row)) hidden.push(row);
  }
  return hidden;
}

/** NodeMetaPatch.layout の検証（本物の update_node_meta と同じ規則）。ラベルは前後の空白を除いて返す。 */
export function validateLayout(layout: NodeLayout): NodeLayout {
  if (!Array.isArray(layout.rows) || !Array.isArray(layout.hidden) || typeof layout.kinds !== "object" || layout.kinds === null) {
    fail("invalid_input", "欄の並びの形が正しくありません。");
  }
  const rows = validateRows(layout.rows);
  const hidden = validateHidden(layout.hidden, rows);
  const { conditions, results } = layout.kinds;
  if (!isConditionsKind(conditions) || !isResultsKind(results)) {
    fail("invalid_input", "条件の種類は none・config・text、結果の種類は none・runs・text のどれかです。");
  }
  return { rows, hidden, kinds: { conditions, results } };
}

/**
 * 並びを置き換えたあとの足した欄の中身（新しい並びの順）。並びから外した足した欄は、空なら見出しごと取り除き、
 * 中身があれば invalid_input（消すのではなく隠してもらう）。
 */
export function relayoutExtra(sections: NodeSections, rows: readonly string[]): NodeSections {
  for (const { label, content } of sections.extra) {
    if (!rows.includes(label) && content.trim() !== "") {
      fail("invalid_input", `「${label}」は中身があるので、消すのではなく隠してください。`);
    }
  }
  const contentOf = new Map(sections.extra.map((item) => [item.label, item.content]));
  const extra = customLabels(rows).map((label) => ({ label, content: contentOf.get(label) ?? "" }));
  return { ...sections, extra };
}

/** そのノードで見出しとして読む行（決まった 4 つ、experiment なら `## 条件` と足した欄）。 */
export function headingLines(type: NodeType, rows: readonly string[]): string[] {
  const lines = BUILTIN_HEADINGS.map(([heading]) => heading);
  if (type !== "experiment") return lines;
  return [...lines, CONDITIONS_HEADING, ...customLabels(rows).map((label) => `## ${label}`)];
}
