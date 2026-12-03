import { describe, expect, it } from "vitest";
import { askPrompt, configPrompt, runNotesPrompt, summaryPrompt } from "./claudePrompts";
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

describe("runNotesPrompt", () => {
  const prompt = runNotesPrompt(node, "/Users/demo/research/llm-prompt-study-code");

  it("points at the code folder and this node's files", () => {
    expect(prompt).toContain("/Users/demo/research/llm-prompt-study-code");
    expect(prompt).toContain("nodes/0002-list-format/config.yaml");
    expect(prompt).toContain("nodes/0002-list-format/runs/");
    expect(prompt).toContain("nodes/0002-list-format/summary.md");
  });

  it("asks for facts about what was run: scripts and functions, commands and inputs, where outputs are", () => {
    expect(prompt).toContain("事実だけ");
    expect(prompt).toContain("スクリプト");
    expect(prompt).toContain("関数");
    expect(prompt).toContain("コマンド");
    expect(prompt).toContain("入力");
    expect(prompt).toContain("出力の場所");
  });

  it("says to write 分からない instead of guessing, and keeps interpretation for the human", () => {
    expect(prompt).toContain("分からないことは「分からない」");
    expect(prompt).toMatch(/書かないこと：.*解釈/);
  });

  it("asks for a short Markdown body whose headings start at ###", () => {
    expect(prompt).toContain("run-notes.md");
    expect(prompt).toContain("###");
    expect(prompt).toContain("短く");
    expect(prompt).toContain("前置き");
  });

  it("does not ask to quote the human's fields", () => {
    expect(prompt).not.toContain("出力形式だけ変えて切り分ける");
  });
});
