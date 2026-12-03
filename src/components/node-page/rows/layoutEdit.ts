/**
 * 実験のページの欄の並び（NodeLayout）を変える純粋関数。保存は updateNodeMeta の layout（検証は Rust が正）。
 * - 消す：決まった欄・中身のある足した欄は隠すだけ（戻せる）。中身が空の足した欄は並びから取り除く
 * - 予測・予測とのズレ・考察は消せない（ブレーキに使う）
 */
import { FIXED_ROWS, type NodeLayout, type RowKey, type RowKinds } from "../../../lib/types";

const ROW_KEYS: readonly string[] = ["rationale", "question", "prediction", "conditions", "results", "gap", "discussion"];
/** 本文の見出しとして使われている名前（足した欄の名前にできない）。 */
const RESERVED_HEADINGS: readonly string[] = ["問い", "予測", "予測とのズレ", "考察", "条件"];
export const MAX_LABEL_LENGTH = 30;

export function isBuiltinRow(row: string): row is RowKey {
  return ROW_KEYS.includes(row);
}

export function canHide(row: string): boolean {
  return !(FIXED_ROWS as readonly string[]).includes(row);
}

/** 欄を消す。content は足した欄の今の中身（空なら並びから取り除く）。 */
export function hideRow(layout: NodeLayout, row: string, content: string): NodeLayout {
  if (!canHide(row) || layout.hidden.includes(row)) return layout;
  if (!isBuiltinRow(row) && content.trim() === "") {
    return { ...layout, rows: layout.rows.filter((r) => r !== row) };
  }
  return { ...layout, hidden: [...layout.hidden, row] };
}

export function restoreRow(layout: NodeLayout, row: string): NodeLayout {
  return { ...layout, hidden: layout.hidden.filter((r) => r !== row) };
}

/** row のすぐ下に、名前 label の欄を足す。 */
export function addRowBelow(layout: NodeLayout, row: string, label: string): NodeLayout {
  const name = label.trim();
  const at = layout.rows.indexOf(row);
  const rows = [...layout.rows];
  rows.splice(at < 0 ? rows.length : at + 1, 0, name);
  return { ...layout, rows };
}

export function setKind<K extends keyof RowKinds>(layout: NodeLayout, row: K, kind: RowKinds[K]): NodeLayout {
  return { ...layout, kinds: { ...layout.kinds, [row]: kind } };
}

/** 足す欄の名前が使えないときの理由。使えるなら null。 */
export function labelError(layout: NodeLayout, label: string): string | null {
  const name = label.trim();
  if (name === "") return "名前を書いてください。";
  if ([...name].length > MAX_LABEL_LENGTH) return `名前は ${MAX_LABEL_LENGTH} 文字までです。`;
  if (/[\r\n]/.test(name)) return "名前に改行は入れられません。";
  if (name.startsWith("#")) return "# で始まる名前は使えません。";
  if (ROW_KEYS.includes(name) || RESERVED_HEADINGS.includes(name)) return "決まった欄と同じ名前は使えません。";
  if (layout.rows.includes(name)) return "同じ名前の欄があります。";
  return null;
}
