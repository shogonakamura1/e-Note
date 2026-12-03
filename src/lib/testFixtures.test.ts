import { describe, expect, it } from "vitest";
import { makeNode, makeStartNode } from "./testFixtures";
import { DEFAULT_KINDS, DEFAULT_ROWS } from "./types";

describe("makeNode：欄の並び・条件の文章・足した欄・実行の記録", () => {
  it("既定では、既定の並び・消した欄なし・既定の種類・空の条件と足した欄・実行の記録なし", () => {
    const node = makeNode({ id: "0001" });
    expect(node.meta).toMatchObject({ rows: [...DEFAULT_ROWS], hidden: [], kinds: DEFAULT_KINDS });
    expect(node.sections).toMatchObject({ conditions: "", extra: [] });
    expect(node.runNotes).toBeNull();
  });

  it("上書きできる", () => {
    const node = makeNode({
      id: "0001",
      meta: { rows: ["prediction", "メモ", "gap", "discussion"], hidden: ["メモ"], kinds: { conditions: "text", results: "text" } },
      sections: { conditions: "プロンプト", extra: [{ label: "メモ", content: "x" }] },
      runNotes: "### 実行したもの",
    });
    expect(node.meta).toMatchObject({ rows: ["prediction", "メモ", "gap", "discussion"], hidden: ["メモ"], kinds: { conditions: "text", results: "text" } });
    expect(node.sections).toMatchObject({ question: "", conditions: "プロンプト", extra: [{ label: "メモ", content: "x" }] });
    expect(node.runNotes).toBe("### 実行したもの");
    expect(makeStartNode({ id: "0002" }).meta.rows).toEqual([...DEFAULT_ROWS]);
  });

  it("ノードごとに別の配列・オブジェクト（片方を変えても他に移らない）", () => {
    const a = makeNode({ id: "0001" });
    const b = makeNode({ id: "0002" });
    expect(a.meta.rows).not.toBe(b.meta.rows);
    expect(a.meta.kinds).not.toBe(b.meta.kinds);
    expect(a.sections.extra).not.toBe(b.sections.extra);
  });
});
