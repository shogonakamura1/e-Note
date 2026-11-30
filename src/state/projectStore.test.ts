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

  it("指定したカードを開き、同じプロジェクトの更新ではそのカードを開いたままにする", () => {
    const nodes = [makeNode({ id: "0001" }), makeNode({ id: "0002", parent: "0001" })];
    store().applySnapshot(makeSnapshot(nodes, { revision: 1 }), "0002");
    expect(store().openId).toBe("0002");
    expect(store().lastOpenedId).toBe("0002");

    store().applySnapshot(makeSnapshot(nodes, { revision: 2 }));
    expect(store().openId).toBe("0002");
  });

  it("開いていたカードのノードが消えたら閉じる", () => {
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 1 }), "0002");
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" })], { revision: 2 }));
    expect(store().openId).toBeNull();
    expect(store().lastOpenedId).toBeNull();
  });

  it("別のプロジェクトを開いたら前のプロジェクトのカードは開かない", () => {
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 1 }), "0002");
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 2, root: "/tmp/other" }));

    expect(store().openId).toBeNull();
  });
});

describe("カードの開閉", () => {
  beforeEach(() => {
    store().clearProject();
    useProjectStore.setState({ lastRevision: Number.NEGATIVE_INFINITY });
    // Node 25 の組み込み localStorage が jsdom のものを覆うことがあるので、テストでは素直な実装に差し替える
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      },
    };
    Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
  });

  const nodes = [makeNode({ id: "0001" }), makeNode({ id: "0002", parent: "0001" })];

  it("閉じても「最後に開いたカード」は残る（書き出しの対象）", () => {
    store().applySnapshot(makeSnapshot(nodes, { revision: 1 }));
    store().setOpen("0002");
    store().setOpen(null);
    expect(store().openId).toBeNull();
    expect(store().lastOpenedId).toBe("0002");
  });

  it("最後に開いていたカードをプロジェクトごとに覚え、次に開いたときはそのカードを開いて始める", () => {
    store().applySnapshot(makeSnapshot(nodes, { revision: 1, root: "/tmp/a" }));
    store().setOpen("0002");
    store().clearProject();
    store().applySnapshot(makeSnapshot(nodes, { revision: 2, root: "/tmp/a" }));
    expect(store().openId).toBe("0002");
  });

  it("閉じた状態で終えたプロジェクトは、閉じたまま始める", () => {
    store().applySnapshot(makeSnapshot(nodes, { revision: 1, root: "/tmp/b" }));
    store().setOpen("0002");
    store().setOpen(null);
    store().clearProject();
    store().applySnapshot(makeSnapshot(nodes, { revision: 2, root: "/tmp/b" }));
    expect(store().openId).toBeNull();
    expect(store().lastOpenedId).toBe("0002");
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
    expect(store().openId).toBe("0002");
  });
});

describe("開いているノードが一時的に読めなくなったとき", () => {
  beforeEach(() => {
    store().clearProject();
    useProjectStore.setState({ lastRevision: Number.NEGATIVE_INFINITY, missingOpenId: null });
    const data = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
      },
    });
  });

  const both = [makeNode({ id: "0001" }), makeNode({ id: "0002", parent: "0001" })];
  const without = [makeNode({ id: "0001" })];

  it("消えている間は閉じ、覚えている「開いていたカード」は上書きしない", () => {
    store().applySnapshot(makeSnapshot(both, { revision: 1, root: "/tmp/r" }), "0002");
    store().applySnapshot(makeSnapshot(without, { revision: 2, root: "/tmp/r" }));
    expect(store().openId).toBeNull();
    expect(window.localStorage.getItem("enote:opened:/tmp/r")).toBe("0002");
  });

  it("ほかのカードを開いていなければ、戻ってきたときにカードを開き直す", () => {
    store().applySnapshot(makeSnapshot(both, { revision: 1 }), "0002");
    store().applySnapshot(makeSnapshot(without, { revision: 2 }));
    store().applySnapshot(makeSnapshot(both, { revision: 3 }));
    expect(store().openId).toBe("0002");
  });

  it("消えている間に別のカードを開いたら、戻ってきても開き直さない", () => {
    store().applySnapshot(makeSnapshot(both, { revision: 1 }), "0002");
    store().applySnapshot(makeSnapshot(without, { revision: 2 }));
    store().setOpen("0001");
    store().applySnapshot(makeSnapshot(both, { revision: 3 }));
    expect(store().openId).toBe("0001");
  });
});
