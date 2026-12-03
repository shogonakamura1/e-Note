import { describe, expect, it } from "vitest";
import { listTodos } from "./todo";
import { makeNode, makeRun, makeSkip, makeStartNode } from "./testFixtures";

const ids = (nodes: readonly { id: string }[]) => nodes.map((n) => n.id);

describe("listTodos", () => {
  it("lists experiments whose results arrived but whose gap or discussion is blank", () => {
    const todos = listTodos([
      makeNode({ id: "0001", runs: [makeRun("seed0", { acc: 1 })], sections: { gap: "当たり", discussion: "なぜなら" } }),
      makeNode({ id: "0002", runs: [makeRun("seed0", { acc: 1 })], sections: { gap: "当たり" } }),
      makeNode({ id: "0003", runs: [makeRun("seed0", { acc: 1 })] }),
    ]);
    expect(ids(todos.reflect)).toEqual(["0002", "0003"]);
  });

  it("leaves skipped nodes to the reflection-debt list", () => {
    const todos = listTodos([makeNode({ id: "0002", runs: [makeRun("seed0", { acc: 1 })], meta: { skip: makeSkip() } })]);
    expect(todos.reflect).toEqual([]);
    expect(todos.total).toBe(0);
  });

  it("lists experiments without results whose prediction is still blank", () => {
    const todos = listTodos([
      makeNode({ id: "0004", meta: { status: "draft" } }),
      makeNode({ id: "0005", meta: { status: "planned" }, sections: { prediction: "上がる" } }),
    ]);
    expect(ids(todos.predict)).toEqual(["0004"]);
  });

  it("lists running experiments once, under predict when the prediction is blank", () => {
    const todos = listTodos([
      makeNode({ id: "0006", meta: { status: "running" }, sections: { prediction: "上がる" } }),
      makeNode({ id: "0007", meta: { status: "running" } }),
    ]);
    expect(ids(todos.running)).toEqual(["0006"]);
    expect(ids(todos.predict)).toEqual(["0007"]);
    expect(todos.total).toBe(2);
  });

  it("does not ask for a prediction on experiments that were closed without results", () => {
    const todos = listTodos([makeNode({ id: "0010", meta: { status: "skipped", skip: makeSkip({ resolvedAt: "2026-11-20T10:00:00+09:00" }) } })]);
    expect(todos.total).toBe(0);
  });

  it("出発点は入れない（予測・結果・考察を持たない）", () => {
    const todos = listTodos([
      makeStartNode({ id: "0001" }),
      makeStartNode({ id: "0002", runs: [makeRun("seed0", { acc: 1 })] }),
      makeStartNode({ id: "0003", meta: { status: "running" } }),
    ]);
    expect(todos.total).toBe(0);
  });

  it("ignores issues", () => {
    const todos = listTodos([makeNode({ id: "0008", meta: { type: "issue", status: "open" } })]);
    expect(todos.total).toBe(0);
  });

  it("does not treat pending runs (no metrics yet) as results", () => {
    const todos = listTodos([makeNode({ id: "0009", meta: { status: "running" }, runs: [makeRun("seed0", null)] })]);
    expect(todos.reflect).toEqual([]);
    expect(ids(todos.predict)).toEqual(["0009"]);
  });
});
