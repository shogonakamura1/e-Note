import { beforeEach, describe, expect, it } from "vitest";
import { makeNode, makeSnapshot } from "../lib/testFixtures";
import { registerFlusher } from "./pendingSaves";
import { openCard } from "./projectActions";
import { useProjectStore } from "./projectStore";

const store = () => useProjectStore.getState();

describe("openCard", () => {
  beforeEach(() => {
    store().clearProject();
    useProjectStore.setState({ lastRevision: Number.NEGATIVE_INFINITY });
    store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 1, root: "/a" }));
  });

  it("無いノードは開かない", async () => {
    expect(await openCard("0009")).toBe(false);
    expect(store().openId).toBeNull();
  });

  it("保存を待っているあいだにプロジェクトが変わったら開かない", async () => {
    const unregister = registerFlusher(async () => {
      store().applySnapshot(makeSnapshot([makeNode({ id: "0001" }), makeNode({ id: "0002" })], { revision: 2, root: "/b" }));
      return null;
    });
    expect(await openCard("0002")).toBe(false);
    expect(store().openId).toBeNull();
    unregister();
  });

  it("保存を待っているあいだにノードが消えたら開かない", async () => {
    const unregister = registerFlusher(async () => {
      store().applySnapshot(makeSnapshot([makeNode({ id: "0001" })], { revision: 3, root: "/a" }));
      return null;
    });
    expect(await openCard("0002")).toBe(false);
    unregister();
  });
});
