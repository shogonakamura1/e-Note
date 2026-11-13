import { describe, expect, it } from "vitest";
import { buildTree, layoutTree, pathFromRoot } from "./tree";
import { makeNode } from "./testFixtures";
import type { ExperimentNode } from "./types";

function n(id: string, parent: string | null): ExperimentNode {
  return makeNode({ id, parent });
}

/** どの入力でも成り立つべき不変条件。 */
function expectInvariants(nodes: readonly ExperimentNode[]) {
  const tree = buildTree(nodes);
  const ids = new Set(nodes.map((node) => node.id));
  expect(new Set(tree.order)).toEqual(ids);
  expect(tree.order).toHaveLength(ids.size);
  expect([...tree.byId.keys()].sort()).toEqual([...ids].sort());
  for (const id of ids) {
    const path = pathFromRoot(tree, id);
    expect(path[path.length - 1]).toBe(id);
    expect(tree.rootIds).toContain(path[0]);
  }
  return tree;
}

describe("buildTree", () => {
  it("builds a normal tree with children sorted by id and preorder rows", () => {
    const tree = expectInvariants([
      n("0003", "0001"),
      n("0001", null),
      n("0002", "0001"),
      n("0004", "0002"),
    ]);
    expect(tree.rootIds).toEqual(["0001"]);
    expect(tree.byId.get("0001")?.childIds).toEqual(["0002", "0003"]);
    expect(tree.order).toEqual(["0001", "0002", "0004", "0003"]);
    expect(tree.byId.get("0004")?.depth).toBe(2);
    expect(tree.byId.get("0004")?.parentId).toBe("0002");
    expect(tree.byId.get("0004")?.isOrphan).toBe(false);
    expect(tree.byId.get("0001")?.isOrphan).toBe(false);
  });

  it("returns an empty model for no nodes", () => {
    const tree = buildTree([]);
    expect(tree.order).toEqual([]);
    expect(tree.rootIds).toEqual([]);
  });

  it("supports multiple roots sorted by id", () => {
    const tree = expectInvariants([n("0002", null), n("0001", null), n("0003", "0002")]);
    expect(tree.rootIds).toEqual(["0001", "0002"]);
    expect(tree.order).toEqual(["0001", "0002", "0003"]);
  });

  it("places a node with a missing parent at the root as an orphan", () => {
    const tree = expectInvariants([n("0001", null), n("0002", "9999"), n("0003", "0002")]);
    expect(tree.rootIds).toEqual(["0001", "0002"]);
    expect(tree.byId.get("0002")?.isOrphan).toBe(true);
    expect(tree.byId.get("0002")?.parentId).toBeNull();
    expect(tree.byId.get("0003")?.isOrphan).toBe(false);
    expect(tree.byId.get("0003")?.depth).toBe(1);
  });

  it("treats a self-parent as an orphan root", () => {
    const tree = expectInvariants([n("0001", "0001")]);
    expect(tree.rootIds).toEqual(["0001"]);
    expect(tree.byId.get("0001")?.isOrphan).toBe(true);
  });

  it("breaks a two-node cycle by rooting both as orphans", () => {
    const tree = expectInvariants([n("0001", "0002"), n("0002", "0001")]);
    expect(tree.rootIds).toEqual(["0001", "0002"]);
    expect(tree.byId.get("0001")?.isOrphan).toBe(true);
    expect(tree.byId.get("0002")?.isOrphan).toBe(true);
  });

  it("breaks a three-node cycle and keeps a healthy node hanging off it", () => {
    const tree = expectInvariants([
      n("0001", "0003"),
      n("0002", "0001"),
      n("0003", "0002"),
      n("0004", "0002"),
    ]);
    expect(tree.rootIds).toEqual(["0001", "0002", "0003"]);
    for (const id of ["0001", "0002", "0003"]) {
      expect(tree.byId.get(id)?.isOrphan).toBe(true);
    }
    expect(tree.byId.get("0004")?.isOrphan).toBe(false);
    expect(tree.byId.get("0004")?.parentId).toBe("0002");
    expect(tree.byId.get("0004")?.depth).toBe(1);
  });

  it("keeps a single copy of a duplicate id (first one wins)", () => {
    const first = makeNode({ id: "0001", title: "first" });
    const second = makeNode({ id: "0001", title: "second" });
    const tree = expectInvariants([first, second, n("0002", "0001")]);
    expect(tree.order).toEqual(["0001", "0002"]);
    expect(tree.byId.get("0001")?.node.meta.title).toBe("first");
  });

  it("sorts numerically so five-digit ids come after four-digit ids", () => {
    const tree = buildTree([n("10000", null), n("9999", null)]);
    expect(tree.rootIds).toEqual(["9999", "10000"]);
  });

  it("includes every node exactly once for a random messy graph", () => {
    const ids = ["0001", "0002", "0003", "0004", "0005", "0006", "0007"];
    let seed = 7;
    const next = () => {
      seed = (seed * 48271) % 2147483647;
      return seed;
    };
    for (let round = 0; round < 200; round += 1) {
      const nodes = ids.map((id) => {
        const pick = next() % (ids.length + 2);
        const parent = pick >= ids.length ? (pick === ids.length ? null : "9999") : (ids[pick] ?? null);
        return n(id, parent);
      });
      expectInvariants(nodes);
    }
  });
});

describe("pathFromRoot", () => {
  it("lists ids from the root to the node inclusive", () => {
    const tree = buildTree([n("0001", null), n("0002", "0001"), n("0003", "0002")]);
    expect(pathFromRoot(tree, "0003")).toEqual(["0001", "0002", "0003"]);
    expect(pathFromRoot(tree, "0001")).toEqual(["0001"]);
  });

  it("returns an empty array for an unknown id", () => {
    expect(pathFromRoot(buildTree([n("0001", null)]), "0999")).toEqual([]);
  });

  it("stops at the orphan that was rooted", () => {
    const tree = buildTree([n("0002", "9999"), n("0003", "0002")]);
    expect(pathFromRoot(tree, "0003")).toEqual(["0002", "0003"]);
  });
});

describe("layoutTree", () => {
  it("positions rows by order and indents by depth", () => {
    const tree = buildTree([
      n("0001", null),
      n("0002", "0001"),
      n("0003", "0002"),
      n("0004", "0001"),
    ]);
    const layout = layoutTree(tree, { rowHeight: 40, indent: 24 });
    expect(layout.get("0001")).toEqual({ x: 0, y: 0 });
    expect(layout.get("0002")).toEqual({ x: 24, y: 40 });
    expect(layout.get("0003")).toEqual({ x: 48, y: 80 });
    expect(layout.get("0004")).toEqual({ x: 24, y: 120 });
    expect(layout.size).toBe(4);
  });
});
