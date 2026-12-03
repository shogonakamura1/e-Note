import { describe, expect, it } from "vitest";
import { DEFAULT_KINDS, DEFAULT_ROWS, type NodeLayout } from "../../../lib/types";
import { addRowBelow, canHide, hideRow, labelError, restoreRow, setKind } from "./layoutEdit";

const base: NodeLayout = { rows: [...DEFAULT_ROWS], hidden: [], kinds: { ...DEFAULT_KINDS } };

describe("layoutEdit", () => {
  it("決まった欄を消すと隠すだけ（並びは残る）。戻すと見える", () => {
    const hidden = hideRow(base, "question", "");
    expect(hidden.rows).toEqual(base.rows);
    expect(hidden.hidden).toEqual(["question"]);
    expect(restoreRow(hidden, "question").hidden).toEqual([]);
  });

  it("予測・予測とのズレ・考察は消せない", () => {
    expect(canHide("prediction")).toBe(false);
    expect(canHide("gap")).toBe(false);
    expect(canHide("discussion")).toBe(false);
    expect(canHide("conditions")).toBe(true);
    expect(canHide("メモ")).toBe(true);
    expect(hideRow(base, "discussion", "")).toBe(base);
  });

  it("中身が空の足した欄は並びから取り除き、中身があれば隠す", () => {
    const withMemo = addRowBelow(base, "conditions", "メモ");
    expect(withMemo.rows).toEqual(["rationale", "question", "prediction", "conditions", "メモ", "results", "gap", "discussion"]);
    expect(hideRow(withMemo, "メモ", "  ").rows).not.toContain("メモ");
    const kept = hideRow(withMemo, "メモ", "書いた");
    expect(kept.rows).toContain("メモ");
    expect(kept.hidden).toEqual(["メモ"]);
  });

  it("種類を変える", () => {
    expect(setKind(base, "conditions", "text").kinds).toEqual({ conditions: "text", results: "runs" });
    expect(setKind(base, "results", "text").kinds).toEqual({ conditions: "config", results: "text" });
  });

  it("足す欄の名前の決まり", () => {
    expect(labelError(base, "使ったプロンプト")).toBeNull();
    expect(labelError(base, "  ")).not.toBeNull();
    expect(labelError(base, "a".repeat(31))).not.toBeNull();
    expect(labelError(base, "#見出し")).not.toBeNull();
    expect(labelError(base, "考察")).not.toBeNull();
    expect(labelError(base, "results")).not.toBeNull();
    expect(labelError(addRowBelow(base, "results", "メモ"), "メモ")).not.toBeNull();
  });
});
