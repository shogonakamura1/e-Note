import { beforeEach, describe, expect, it } from "vitest";
import { makeNode, makeSnapshot } from "../lib/testFixtures";
import { detectFreshLocks, useProjectStore } from "./projectStore";

const store = () => useProjectStore.getState();

describe("applySnapshot", () => {
  beforeEach(() => {
    store().clearProject();
    // revision は閉じても戻らない（仕様）。テストごとに新しいアプリとして始める
    useProjectStore.setState({ lastRevision: Number.NEGATIVE_INFINITY });
  });

  it("keeps the newer snapshot when an older response arrives late", () => {
    const newer = makeSnapshot([makeNode({ id: "0001", title: "新しい" })], { revision: 12 });
    const older = makeSnapshot([makeNode({ id: "0001", title: "古い" })], { revision: 11 });

    store().applySnapshot(newer);
    store().applySnapshot(older);

    expect(store().snapshot?.nodes[0].meta.title).toBe("新しい");
  });

  it("replaces the state with a snapshot of the same or a later revision", () => {
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001", title: "a" })], { revision: 5 }));
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001", title: "b" })], { revision: 6 }));

    expect(store().snapshot?.nodes[0].meta.title).toBe("b");
  });

  it("selects the requested node, or keeps the current one while it still exists", () => {
    const nodes = [makeNode({ id: "0001" }), makeNode({ id: "0002", parent: "0001" })];
    store().applySnapshot(makeSnapshot(nodes, { revision: 1 }), "0002");
    expect(store().selectedId).toBe("0002");

    store().applySnapshot(makeSnapshot(nodes, { revision: 2 }));
    expect(store().selectedId).toBe("0002");
  });

  it("drops the selection of the previous project when another project is opened", () => {
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 1 }), "0002");
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 2, root: "/tmp/other" }));

    expect(store().selectedId).toBe("0001");
  });
});

describe("detectFreshLocks", () => {
  it("reports nodes whose prediction became locked since the previous snapshot", () => {
    const before = makeSnapshot([makeNode({ id: "0003", predictionState: "open" })]);
    const after = makeSnapshot([makeNode({ id: "0003", predictionState: "locked" })]);

    expect(detectFreshLocks(before, after)).toEqual(["0003"]);
  });

  it("reports nothing on the first snapshot of a project", () => {
    const first = makeSnapshot([makeNode({ id: "0001", predictionState: "locked" })]);

    expect(detectFreshLocks(null, first)).toEqual([]);
  });
});

describe("applySnapshot: 閉じたあとと古い応答", () => {
  beforeEach(() => {
    store().clearProject();
    // revision は閉じても戻らない（仕様）。テストごとに新しいアプリとして始める
    useProjectStore.setState({ lastRevision: Number.NEGATIVE_INFINITY });
  });

  it("閉じた直後に届いた古いスナップショットでプロジェクトを再表示しない", () => {
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" })], { revision: 40 }));
    store().clearProject();
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" })], { revision: 39 }));

    expect(store().snapshot).toBeNull();
    expect(store().phase).toBe("welcome");
  });

  it("古い応答を捨てるときも、手元にあるノードを選ぶ指定だけは適用する", () => {
    const nodes = [makeNode({ id: "0001" }), makeNode({ id: "0002", parent: "0001" })];
    store().applySnapshot(makeSnapshot(nodes, { revision: 60 }), "0001");
    store().applySnapshot(makeSnapshot(nodes, { revision: 59 }), "0002");

    expect(store().snapshot?.revision).toBe(60);
    expect(store().selectedId).toBe("0002");
  });
});
