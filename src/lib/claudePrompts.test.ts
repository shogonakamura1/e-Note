import { describe, expect, it } from "vitest";
import { askPrompt, configPrompt, summaryPrompt } from "./claudePrompts";
import { makeNode, makeRun } from "./testFixtures";

const parent = makeNode({ id: "0001", dirName: "0001-baseline", title: "ベースライン", runs: [makeRun("seed0", { acc: 0.5 })] });
const node = makeNode({
  id: "0002",
  dirName: "0002-list-format",
  title: "出力をJSONリストに強制",
  parent: "0001",
  meta: { rationale: "出力形式だけ変えて切り分ける" },
  runs: [makeRun("seed0", { acc: 0.6 })],
});

describe("summaryPrompt", () => {
  const prompt = summaryPrompt(node, parent);

  it("points at this node's results and the parent's results", () => {
    expect(prompt).toContain("nodes/0002-list-format/runs/");
    expect(prompt).toContain("nodes/0001-baseline/runs/");
  });

  it("asks for facts only and keeps interpretation for the human", () => {
    expect(prompt).toContain("事実だけ");
    expect(prompt).toMatch(/書かないこと：解釈/);
    expect(prompt).toContain("予測");
  });

  it("asks for the summary.md body only, starting with the summary heading", () => {
    expect(prompt).toContain("## 結果サマリ");
    expect(prompt).toContain("前置き");
  });

  it("does not mention a parent when there is none", () => {
    expect(summaryPrompt(parent, null)).not.toContain("親");
  });
});

describe("configPrompt", () => {
  const prompt = configPrompt(node, parent);

  it("quotes the human's rationale as the only source of the change", () => {
    expect(prompt).toContain("「出力形式だけ変えて切り分ける」");
    expect(prompt).toContain("nodes/0002-list-format/config.yaml");
    expect(prompt).toContain("nodes/0001-baseline/config.yaml");
  });

  it("asks for one key at a time and the whole file in a single yaml block", () => {
    expect(prompt).toContain("1 つ");
    expect(prompt).toContain("```yaml");
  });
});

describe("askPrompt", () => {
  it("passes the question through and adds the open node as context", () => {
    const prompt = askPrompt("seed のばらつきはどのくらい？", node);
    expect(prompt).toContain("nodes/0002-list-format/");
    expect(prompt.endsWith("seed のばらつきはどのくらい？")).toBe(true);
  });

  it("is just the question when no card is open", () => {
    expect(askPrompt("  全体の流れは？ ", null)).toBe("全体の流れは？");
  });
});
