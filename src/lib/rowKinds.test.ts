import { describe, expect, it } from "vitest";
import { showConfigBlock, showRunsBlock } from "./rowKinds";
import { makeNode, makeRun } from "./testFixtures";
import type { RowKinds } from "./types";

const withKinds = (kinds: RowKinds, spec: Partial<Parameters<typeof makeNode>[0]> = {}) => makeNode({ id: "0001", ...spec, meta: { kinds } });

describe("showConfigBlock", () => {
  it("kinds.conditions が config のときだけ（`## 条件` の文章とは別に決まる）", () => {
    expect(showConfigBlock(withKinds({ conditions: "config", results: "none" }, { sections: { conditions: "文章" } }))).toBe(true);
    expect(showConfigBlock(withKinds({ conditions: "text", results: "none" }, { config: { a: 1 } }))).toBe(false);
    expect(showConfigBlock(withKinds({ conditions: "none", results: "none" }, { config: { a: 1 } }))).toBe(false);
  });
});

describe("showRunsBlock", () => {
  const runs = [makeRun("seed0", null)];

  it("runs なら run が無くても出す。text（数値を切った）なら run があっても出さない", () => {
    expect(showRunsBlock(withKinds({ conditions: "none", results: "runs" }))).toBe(true);
    expect(showRunsBlock(withKinds({ conditions: "none", results: "text" }, { runs }))).toBe(false);
  });

  it("none なら run（結果待ちを含む）があるときだけ。summary.md とは別に決まる", () => {
    expect(showRunsBlock(withKinds({ conditions: "none", results: "none" }, { runs }))).toBe(true);
    expect(showRunsBlock(withKinds({ conditions: "none", results: "none" }, { summary: "まとめ" }))).toBe(false);
  });
});
