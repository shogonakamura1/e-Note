import { describe, expect, it } from "vitest";
import {
  applyClaudeEvent,
  extractSummaryBody,
  extractYamlBlock,
  startTurn,
  withoutYamlBlock,
  type ClaudeTurn,
} from "./claudeTranscript";

const base = (): ClaudeTurn =>
  startTurn({ runId: "r1", mode: "ask", root: "/p", nodeId: "0002", label: "質問" });

describe("applyClaudeEvent", () => {
  it("starts running with nothing received", () => {
    expect(base()).toMatchObject({ status: "running", text: "", tools: [], sessionId: null, error: null });
  });

  it("accumulates streamed text and remembers the session", () => {
    let turn = applyClaudeEvent(base(), { kind: "started", sessionId: "s1", model: "m" });
    turn = applyClaudeEvent(turn, { kind: "text", text: "読んで" });
    turn = applyClaudeEvent(turn, { kind: "text", text: "みます" });
    expect(turn.text).toBe("読んでみます");
    expect(turn.sessionId).toBe("s1");
  });

  it("lists what Claude read", () => {
    const turn = applyClaudeEvent(base(), { kind: "tool", name: "Read", detail: "nodes/0002/runs/seed0/metrics.json" });
    expect(turn.tools).toEqual([{ name: "Read", detail: "nodes/0002/runs/seed0/metrics.json" }]);
  });

  it("replaces the streamed text with the final answer when done", () => {
    let turn = applyClaudeEvent(base(), { kind: "text", text: "確認します。" });
    turn = applyClaudeEvent(turn, { kind: "done", text: "答えです。", sessionId: "s2" });
    expect(turn).toMatchObject({ status: "done", text: "答えです。", sessionId: "s2" });
  });

  it("keeps the streamed text when the final answer is empty", () => {
    let turn = applyClaudeEvent(base(), { kind: "text", text: "途中まで" });
    turn = applyClaudeEvent(turn, { kind: "done", text: "", sessionId: null });
    expect(turn.text).toBe("途中まで");
  });

  it("records a failure", () => {
    const turn = applyClaudeEvent(base(), { kind: "failed", message: "ログインしていません" });
    expect(turn).toMatchObject({ status: "failed", error: "ログインしていません" });
  });

  it("ignores anything after the turn has ended", () => {
    const done = applyClaudeEvent(base(), { kind: "done", text: "答え", sessionId: null });
    expect(applyClaudeEvent(done, { kind: "text", text: "余計" })).toBe(done);
    expect(applyClaudeEvent(done, { kind: "failed", message: "x" })).toBe(done);
  });

  it("does not change the turn it was given", () => {
    const turn = base();
    applyClaudeEvent(turn, { kind: "text", text: "a" });
    expect(turn.text).toBe("");
  });
});

describe("extractYamlBlock", () => {
  it("takes the first yaml code block", () => {
    const text = "案です。\n```yaml\nmodel:\n  name: x\n```\n変えたのは model.name です。";
    expect(extractYamlBlock(text)).toBe("model:\n  name: x\n");
  });

  it("accepts yml and an unlabeled block", () => {
    expect(extractYamlBlock("```yml\na: 1\n```")).toBe("a: 1\n");
    expect(extractYamlBlock("```\na: 1\n```")).toBe("a: 1\n");
  });

  it("returns null when there is no block", () => {
    expect(extractYamlBlock("a: 1")).toBeNull();
  });
});

describe("withoutYamlBlock", () => {
  it("leaves only the explanation around the proposal", () => {
    expect(withoutYamlBlock("案です。\n```yaml\na: 1\n```\n変えたのは a です。")).toBe("案です。\n\n変えたのは a です。");
  });

  it("returns the text unchanged when there is no block", () => {
    expect(withoutYamlBlock("値が決められませんでした")).toBe("値が決められませんでした");
  });
});

describe("extractSummaryBody", () => {
  it("unwraps a markdown fence around the whole answer", () => {
    expect(extractSummaryBody("```markdown\n## 結果サマリ\n- a\n```")).toBe("## 結果サマリ\n- a\n");
  });

  it("keeps an answer that is already plain markdown", () => {
    expect(extractSummaryBody("\n## 結果サマリ\n- a\n\n")).toBe("## 結果サマリ\n- a\n");
  });
});
