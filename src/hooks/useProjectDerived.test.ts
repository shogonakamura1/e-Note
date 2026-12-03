import { describe, expect, it } from "vitest";
import { makeNode, makeSkip, makeSnapshot, makeStartNode } from "../lib/testFixtures";
import { deriveProject } from "./useProjectDerived";

const base = makeNode({ id: "0001", config: { model: { name: "a" }, generation: { temperature: 0.7 } } });
const issue = makeNode({ id: "0002", parent: "0001", meta: { type: "issue", status: "open" } });
const fromIssue = makeNode({ id: "0003", parent: "0002", config: { model: { name: "a" }, generation: { temperature: 0.2 } } });
const lonelyIssue = makeNode({ id: "0004", meta: { type: "issue", status: "open" } });
const fromLonely = makeNode({ id: "0005", parent: "0004", config: { model: { name: "b" } } });

describe("deriveProject: 条件の diff の比較相手", () => {
  const derived = deriveProject(makeSnapshot([base, issue, fromIssue, lonelyIssue, fromLonely]));

  it("issue から生やした実験は、issue の親の実験と比べる", () => {
    expect(derived.diffBase.get("0003")).toBe("0001");
    expect(derived.diffs.get("0003")?.changes.map((c) => c.key)).toEqual(["generation.temperature"]);
  });

  it("issue には diff が無い。祖先に実験が無ければ diff も無い（全キーを一覧）", () => {
    expect(derived.diffs.get("0002")).toBeNull();
    expect(derived.diffs.get("0005")).toBeNull();
    expect(derived.diffBase.get("0005")).toBeNull();
  });
});

describe("deriveProject: 出発点（start）", () => {
  const start = makeStartNode({ id: "0001", config: { model: { name: "a" }, data: { dataset: "new" } }, meta: { skip: makeSkip() } });
  const first = makeNode({ id: "0002", parent: "0001", config: { model: { name: "a" }, data: { dataset: "new" }, generation: { temperature: 0.2 } } });
  const issueUnder = makeNode({ id: "0003", parent: "0002", meta: { type: "issue", status: "open" } });
  const fromIssue = makeNode({ id: "0004", parent: "0003", config: { model: { name: "b" } } });
  const derived = deriveProject(makeSnapshot([start, first, issueUnder, fromIssue]));

  it("出発点の下の実験は、出発点の config.yaml と比べる", () => {
    expect(derived.diffBase.get("0002")).toBe("0001");
    expect(derived.diffs.get("0002")?.changes.map((c) => c.key)).toEqual(["generation.temperature"]);
  });

  it("出発点自身には比較相手が無い（ルートの実験と同じく必須キーを見せる）", () => {
    expect(derived.diffBase.get("0001")).toBeNull();
    expect(derived.diffs.get("0001")).toBeNull();
  });

  it("issue を挟んでも、いちばん近い実験と比べる（出発点より近い実験があればそちら）", () => {
    expect(derived.diffBase.get("0004")).toBe("0002");
  });

  it("出発点は考察負債・やることに入らない", () => {
    expect(derived.debtNodes.map((n) => n.id)).not.toContain("0001");
    const todoIds = [...derived.todos.reflect, ...derived.todos.predict, ...derived.todos.running].map((n) => n.id);
    expect(todoIds).not.toContain("0001");
  });
});
