/** 画面に出す言葉と日付の書式。判定はしない（表示だけ）。 */
import type { NodeStatus, RowKey, SectionKey } from "../../lib/types";

export const STATUS_LABELS: Record<NodeStatus, string> = {
  draft: "下書き",
  planned: "予定",
  running: "実行中",
  done: "結果あり",
  reviewed: "考察済み",
  skipped: "考察スキップ",
  open: "未解決",
  closed: "閉じた",
  start: "出発点",
};

/** issue の状態の言い方（未解決／0007 で解決／解決／見送り）。 */
export function issueStateText(state: "open" | "completed" | "not_planned", closedBy: string | null): string {
  if (state === "open") return "未解決";
  if (state === "not_planned") return "見送り";
  return closedBy ? `${closedBy} で解決` : "解決";
}

/** 再通知の条件の文言は書き出しと同じものを使う（src/lib/debt.ts）。 */
export { SKIP_TRIGGER_LABELS as TRIGGER_LABELS } from "../../lib/debt";

export const SECTION_LABELS: Record<SectionKey, string> = {
  question: "問い",
  prediction: "予測",
  gap: "予測とのズレ",
  discussion: "考察",
  conditions: "条件",
};

/** 実験のページの決まった欄の名前。 */
export const ROW_LABELS: Record<RowKey, string> = {
  rationale: "判断",
  question: "問い",
  prediction: "予測",
  conditions: "条件",
  results: "結果",
  gap: "予測とのズレ",
  discussion: "考察",
};

/** 足した欄の入力欄の id（ラベルは日本語なので、並びの位置で作る）。 */
export function extraFieldId(index: number): string {
  return `field-extra-${index}`;
}

/** DOM 上の欄の id。ゲートの「考察を書く」でフォーカスを移すのに使う。 */
export function sectionFieldId(section: SectionKey): string {
  return `field-${section}`;
}

interface DateParts {
  y: string;
  m: string;
  d: string;
  hh: string;
  mm: string;
}

/** RFC 3339 の文字列から、書かれているままの日付と時刻を取り出す（タイムゾーン変換しない）。 */
function parts(iso: string | null): DateParts | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return null;
  return { y: m[1], m: m[2], d: m[3], hh: m[4] ?? "00", mm: m[5] ?? "00" };
}

/** 2026-11-11 13:00 */
export function formatDateTime(iso: string | null): string {
  const p = parts(iso);
  return p ? `${p.y}-${p.m}-${p.d} ${p.hh}:${p.mm}` : "日時不明";
}

/** 11月11日 */
export function formatMonthDay(iso: string | null): string {
  const p = parts(iso);
  return p ? `${Number(p.m)}月${Number(p.d)}日` : "日付不明";
}

/** 日付印の中段：26.11.11 */
export function formatStampDate(iso: string | null): string {
  const p = parts(iso);
  return p ? `${p.y.slice(2)}.${p.m}.${p.d}` : "--.--.--";
}

/** 2026-11-11 */
export function formatDate(iso: string | null): string {
  const p = parts(iso);
  return p ? `${p.y}-${p.m}-${p.d}` : "日付不明";
}

/** 設定キーの末尾（generation.temperature → temperature）。 */
export function shortKey(key: string): string {
  const i = key.lastIndexOf(".");
  return i < 0 ? key : key.slice(i + 1);
}
