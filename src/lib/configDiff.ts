/**
 * config.yaml の親子 diff と対照チェック。純粋関数のみ（React・Tauri に依存しない）。
 * 仕様は docs/architecture.md「5. フロントのロジック層」を参照。
 */
import { diffChars, diffLines } from "diff";
import type { ConfigTemplate, JsonValue } from "./types";

/** 対照チェックで警告を出す変更キー数。 */
export const CONTROL_CHECK_THRESHOLD = 2;

/** これより長い文字列、または改行を含む文字列は行 diff で見せる。 */
export const LONG_TEXT_LENGTH = 80;

export type DiffKind = "changed" | "added" | "removed" | "unchanged";

/**
 * - normal:  対照チェックで数える
 * - env:     数えるが「意図しない差分」として別色にする（template.envKeys に一致）
 * - ignored: 対照チェックで数えない（template.ignoreInDiff に一致）
 * 両方に一致するキーは ignored を優先する。
 */
export type KeyClass = "normal" | "env" | "ignored";

export interface InlineSegment {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  kind: "added" | "removed" | "context";
  text: string;
  /** 対になる行との文字単位の差分（強調表示用）。対が無ければ null。 */
  segments: InlineSegment[] | null;
}

export interface ConfigDiffEntry {
  /** ドット区切りのキー（例: generation.temperature）。 */
  key: string;
  kind: DiffKind;
  keyClass: KeyClass;
  oldValue: JsonValue | undefined;
  newValue: JsonValue | undefined;
  /** 表示用の文字列。値が無い側は null。 */
  oldText: string | null;
  newText: string | null;
  /** 長文の変更のときだけ入る行 diff。それ以外は null。 */
  lines: DiffLine[] | null;
}

export interface ConfigDiffResult {
  /** 全キー。子の config の並び順、削除キーは親での位置に差し込む。 */
  entries: ConfigDiffEntry[];
  /** kind が unchanged 以外。 */
  changes: ConfigDiffEntry[];
  unchanged: ConfigDiffEntry[];
  /** 対照チェックで数える変更数（ignored を除く。env は含む）。 */
  countedChangeCount: number;
  envChangeCount: number;
  /** countedChangeCount >= CONTROL_CHECK_THRESHOLD */
  needsControlReason: boolean;
}

function isPlainObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** ネストしたオブジェクトをドット区切りの葉に平坦化する。配列は葉として扱う。 */
export function flattenConfig(config: JsonValue | null): Array<[string, JsonValue]> {
  if (config === null || !isPlainObject(config)) return [];
  const leaves: Array<[string, JsonValue]> = [];
  const walk = (value: { [key: string]: JsonValue }, prefix: string): void => {
    for (const [name, child] of Object.entries(value)) {
      const key = prefix === "" ? name : `${prefix}.${name}`;
      if (isPlainObject(child) && Object.keys(child).length > 0) {
        walk(child, key);
      } else {
        leaves.push([key, child]);
      }
    }
  };
  walk(config, "");
  return leaves;
}

/** パターンと同じキー、またはその配下（`env` は `env.libs` にも一致）なら true。 */
export function matchesKeyPattern(key: string, pattern: string): boolean {
  return key === pattern || key.startsWith(`${pattern}.`);
}

export function classifyKey(key: string, template: ConfigTemplate): KeyClass {
  if (template.ignoreInDiff.some((pattern) => matchesKeyPattern(key, pattern))) {
    return "ignored";
  }
  if (template.envKeys.some((pattern) => matchesKeyPattern(key, pattern))) return "env";
  return "normal";
}

function formatJsonLike(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(formatJsonLike).join(", ")}]`;
  if (isPlainObject(value)) {
    const members = Object.entries(value).map(
      ([name, child]) => `${JSON.stringify(name)}: ${formatJsonLike(child)}`,
    );
    return `{${members.join(", ")}}`;
  }
  return JSON.stringify(value);
}

/** 葉の値を1行の表示用文字列にする（文字列はそのまま、配列・オブジェクトは JSON 風）。 */
export function formatConfigValue(value: JsonValue): string {
  return typeof value === "string" ? value : formatJsonLike(value);
}

function deepEqual(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index] ?? null));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    if (keysA.length !== Object.keys(b).length) return false;
    return keysA.every(
      (key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key] ?? null, b[key] ?? null),
    );
  }
  return false;
}

function isLongText(value: JsonValue | undefined): boolean {
  return (
    typeof value === "string" && (value.includes("\n") || value.length > LONG_TEXT_LENGTH)
  );
}

/** diffLines の塊を行ごとに分ける（末尾の改行で空行ができないように）。 */
function splitLines(text: string): string[] {
  const rows = text.split("\n");
  if (rows[rows.length - 1] === "") rows.pop();
  return rows;
}

function pairSegments(
  oldLine: string,
  newLine: string,
): { removed: InlineSegment[]; added: InlineSegment[] } {
  const removed: InlineSegment[] = [];
  const added: InlineSegment[] = [];
  for (const part of diffChars(oldLine, newLine)) {
    if (part.added) added.push({ text: part.value, changed: true });
    else if (part.removed) removed.push({ text: part.value, changed: true });
    else {
      removed.push({ text: part.value, changed: false });
      added.push({ text: part.value, changed: false });
    }
  }
  return { removed, added };
}

export type FoldedLine = DiffLine | { kind: "folded"; count: number };

/**
 * 行 diff のうち、変わった行の前後 `context` 行だけを残し、ほかの変わらない行は「N 行」に畳む。
 * 畳むのは 2 行以上続くときだけ（1 行なら見せたほうが短い）。
 */
export function foldUnchangedLines(lines: readonly DiffLine[], context: number): FoldedLine[] {
  const near = lines.map((_, i) =>
    lines.slice(Math.max(0, i - context), i + context + 1).some((l) => l.kind !== "context"),
  );
  const result: FoldedLine[] = [];
  let run: DiffLine[] = [];
  const flush = () => {
    if (run.length >= 2) result.push({ kind: "folded", count: run.length });
    else result.push(...run);
    run = [];
  };
  lines.forEach((line, i) => {
    if (near[i]) {
      flush();
      result.push(line);
    } else {
      run.push(line);
    }
  });
  flush();
  return result;
}

/** 削除行と追加行が同数で隣り合うときだけ、対応する行同士に文字単位の差分を付ける。 */
export function buildLineDiff(oldText: string, newText: string): DiffLine[] {
  const parts = diffLines(oldText, newText);
  const result: DiffLine[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined) continue;
    const rows = splitLines(part.value);
    if (!part.removed && !part.added) {
      rows.forEach((text) => result.push({ kind: "context", text, segments: null }));
      continue;
    }
    const next = parts[index + 1];
    const addedRows = part.removed && next?.added ? splitLines(next.value) : null;
    if (part.removed && addedRows !== null && addedRows.length === rows.length) {
      const pairs = rows.map((row, i) => pairSegments(row, addedRows[i] ?? ""));
      pairs.forEach((pair, i) =>
        result.push({ kind: "removed", text: rows[i] ?? "", segments: pair.removed }),
      );
      pairs.forEach((pair, i) =>
        result.push({ kind: "added", text: addedRows[i] ?? "", segments: pair.added }),
      );
      index += 1;
      continue;
    }
    const kind = part.removed ? "removed" : "added";
    rows.forEach((text) => result.push({ kind, text, segments: null }));
  }
  return result;
}

/** 子のキー順に、削除キーを親での直前のキーの後ろへ差し込んだキー列。 */
function mergeKeyOrder(parentKeys: string[], childKeys: string[]): string[] {
  const childSet = new Set(childKeys);
  const merged = [...childKeys];
  parentKeys.forEach((key, index) => {
    if (childSet.has(key)) return;
    const previous = index === 0 ? undefined : parentKeys[index - 1];
    const at = previous === undefined ? -1 : merged.indexOf(previous);
    merged.splice(at + 1, 0, key);
  });
  return merged;
}

function buildEntry(
  key: string,
  oldValue: JsonValue | undefined,
  newValue: JsonValue | undefined,
  template: ConfigTemplate,
): ConfigDiffEntry {
  let kind: DiffKind = "changed";
  if (oldValue === undefined) kind = "added";
  else if (newValue === undefined) kind = "removed";
  else if (deepEqual(oldValue, newValue)) kind = "unchanged";
  const oldText = oldValue === undefined ? null : formatConfigValue(oldValue);
  const newText = newValue === undefined ? null : formatConfigValue(newValue);
  const wantsLines =
    kind === "changed" && (isLongText(oldValue) || isLongText(newValue));
  const lines =
    wantsLines && oldText !== null && newText !== null ? buildLineDiff(oldText, newText) : null;
  return {
    key,
    kind,
    keyClass: classifyKey(key, template),
    oldValue,
    newValue,
    oldText,
    newText,
    lines,
  };
}

/** parent が null（ルートや親に config が無い）のときは全キーが added になる。 */
export function diffConfigs(
  parent: JsonValue | null,
  child: JsonValue | null,
  template: ConfigTemplate,
): ConfigDiffResult {
  const parentLeaves = flattenConfig(parent);
  const childLeaves = flattenConfig(child);
  const parentMap = new Map(parentLeaves);
  const childMap = new Map(childLeaves);
  const keys = mergeKeyOrder(
    parentLeaves.map(([key]) => key),
    childLeaves.map(([key]) => key),
  );
  const entries = keys.map((key) =>
    buildEntry(key, parentMap.get(key), childMap.get(key), template),
  );
  const changes = entries.filter((entry) => entry.kind !== "unchanged");
  const counted = changes.filter((entry) => entry.keyClass !== "ignored");
  return {
    entries,
    changes,
    unchanged: entries.filter((entry) => entry.kind === "unchanged"),
    countedChangeCount: counted.length,
    envChangeCount: counted.filter((entry) => entry.keyClass === "env").length,
    needsControlReason: counted.length >= CONTROL_CHECK_THRESHOLD,
  };
}

function lookup(config: JsonValue | null, key: string): JsonValue | undefined {
  let current: JsonValue | undefined = config ?? undefined;
  for (const name of key.split(".")) {
    if (current === undefined || !isPlainObject(current)) return undefined;
    current = current[name];
  }
  return current;
}

/** template.required のうち、無い・null・空文字のキーを返す。 */
export function findMissingRequired(
  config: JsonValue | null,
  template: ConfigTemplate,
): string[] {
  return template.required.filter((key) => {
    const value = lookup(config, key);
    return value === undefined || value === null || value === "";
  });
}
