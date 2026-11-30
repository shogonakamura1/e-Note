import { describe, expect, it } from "vitest";
import { makeNode, makeSnapshot } from "../lib/testFixtures";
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
