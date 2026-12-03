import { describe, expect, it } from "vitest";
import { buildTree, layoutCanvas, nearestConfigAncestor, nearestExperimentAncestor, pathFromRoot } from "./tree";
import { makeNode, makeStartNode } from "./testFixtures";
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

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const OPTIONS = { columnGap: 60, rowGap: 16, rootGap: 40 };

function boxes(
  nodes: readonly ExperimentNode[],
  sizes: Record<string, { width: number; height: number }>,
  fallback = { width: 200, height: 100 },
): Map<string, Box> {
  const tree = buildTree(nodes);
  const sizeOf = (id: string) => sizes[id] ?? fallback;
  const layout = layoutCanvas(tree, sizeOf, OPTIONS);
  return new Map([...layout].map(([id, p]) => [id, { ...p, ...sizeOf(id) }]));
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function expectNoOverlap(layout: ReadonlyMap<string, Box>) {
  const list = [...layout.entries()];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      expect(overlaps(list[i][1], list[j][1]), `${list[i][0]} と ${list[j][0]} が重なる`).toBe(false);
    }
  }
}

describe("layoutCanvas", () => {
  const sample = [n("0001", null), n("0002", "0001"), n("0003", "0001"), n("0004", "0001"), n("0005", "0002")];

  it("親の右に子を置き、列の x はその深さのカードの最大幅の累積", () => {
    const layout = boxes(sample, { "0002": { width: 880, height: 600 } });
    expect(layout.get("0001")).toMatchObject({ x: 0, y: 0 });
    expect(layout.get("0002")?.x).toBe(200 + 60);
    expect(layout.get("0003")?.x).toBe(200 + 60);
    expect(layout.get("0005")?.x).toBe(200 + 60 + 880 + 60);
  });

  it("親は自分の部分木の上端に揃い、兄弟は上下に間隔を空けて積む", () => {
    const layout = boxes(sample, { "0002": { width: 200, height: 120 }, "0005": { width: 200, height: 300 } });
    expect(layout.get("0002")?.y).toBe(layout.get("0001")?.y);
    expect(layout.get("0005")?.y).toBe(layout.get("0002")?.y);
    // 0002 の部分木（0005 が高い）の下端 + 間隔
    expect(layout.get("0003")?.y).toBe(300 + 16);
    expect(layout.get("0004")?.y).toBe(300 + 16 + 100 + 16);
  });

  it("大きさがばらばらでも重ならない", () => {
    const nodes = [
      n("0001", null),
      n("0002", "0001"),
      n("0003", "0002"),
      n("0004", "0002"),
      n("0005", "0001"),
      n("0006", "0005"),
      n("0007", null),
    ];
    const sizes = {
      "0001": { width: 280, height: 40 },
      "0002": { width: 880, height: 700 },
      "0003": { width: 120, height: 900 },
      "0004": { width: 400, height: 20 },
      "0005": { width: 280, height: 260 },
      "0006": { width: 600, height: 50 },
      "0007": { width: 900, height: 90 },
    };
    expectNoOverlap(boxes(nodes, sizes));
  });

  it("複数のルート・存在しない親・循環があっても、全ノードを 1 回ずつ重ならずに置く", () => {
    const nodes = [n("0001", null), n("0002", "0009"), n("0003", "0004"), n("0004", "0003"), n("0005", "0001"), n("0006", null)];
    const layout = boxes(nodes, {});
    expect([...layout.keys()].sort()).toEqual(["0001", "0002", "0003", "0004", "0005", "0006"]);
    expectNoOverlap(layout);
    // ルートは上下に積む（同じ列）
    const rootXs = ["0001", "0002", "0003", "0004", "0006"].map((id) => layout.get(id)?.x);
    expect(new Set(rootXs)).toEqual(new Set([0]));
  });

  it("大きさが変わったカードより上・左のカードは動かない", () => {
    const nodes = [
      n("0001", null),
      n("0002", "0001"),
      n("0003", "0002"),
      n("0004", "0001"),
      n("0005", "0004"),
      n("0006", null),
    ];
    const before = boxes(nodes, {});
    const after = boxes(nodes, { "0004": { width: 880, height: 640 } });
    // 0004 より上（深さ優先で前）のカードは上下に動かない
    for (const id of ["0001", "0002", "0003"]) {
      expect(after.get(id)?.y, id).toBe(before.get(id)?.y);
    }
    // 0004 の列とそれより左の列は横にも動かない（0003 は 0004 より右の列なので右へずれてよい）
    for (const id of ["0001", "0002"]) {
      expect(after.get(id)?.x, id).toBe(before.get(id)?.x);
    }
    expect(after.get("0004")?.y).toBe(before.get("0004")?.y);
    // 下・右は動く
    expect(after.get("0005")?.x).toBeGreaterThan(before.get("0005")?.x ?? 0);
    expect(after.get("0006")?.y).toBeGreaterThan(before.get("0006")?.y ?? 0);
    expectNoOverlap(after);
  });

  it("ノードが無ければ空", () => {
    expect(layoutCanvas(buildTree([]), () => ({ width: 1, height: 1 }), OPTIONS).size).toBe(0);
  });
});

describe("nearestExperimentAncestor", () => {
  const issue = (id: string, parent: string | null) => makeNode({ id, parent, meta: { type: "issue", status: "open" } });

  it("親が実験ならその親", () => {
    const tree = buildTree([n("0001", null), n("0002", "0001")]);
    expect(nearestExperimentAncestor(tree, "0002")).toBe("0001");
  });

  it("親が issue なら、issue を飛ばしていちばん近い祖先の実験", () => {
    const tree = buildTree([n("0001", null), issue("0002", "0001"), n("0003", "0002")]);
    expect(nearestExperimentAncestor(tree, "0003")).toBe("0001");
  });

  it("祖先に実験が無い・ルート・無い id なら null", () => {
    const tree = buildTree([issue("0001", null), n("0002", "0001"), n("0003", null)]);
    expect(nearestExperimentAncestor(tree, "0002")).toBeNull();
    expect(nearestExperimentAncestor(tree, "0003")).toBeNull();
    expect(nearestExperimentAncestor(tree, "0099")).toBeNull();
  });

  it("循環していても止まる（ルート扱い）", () => {
    const tree = buildTree([n("0001", "0002"), n("0002", "0001")]);
    expect(nearestExperimentAncestor(tree, "0001")).toBeNull();
  });
});

describe("出発点（start）と祖先のたどり方", () => {
  const issue = (id: string, parent: string | null) => makeNode({ id, parent, meta: { type: "issue", status: "open" } });
  const start = (id: string, parent: string | null = null) => makeStartNode({ id, parent });

  it("nearestExperimentAncestor：出発点の下の最初の実験には、ゲートを持つ実験が無い（null）", () => {
    const tree = buildTree([start("0001"), n("0002", "0001"), n("0003", "0002")]);
    expect(nearestExperimentAncestor(tree, "0002")).toBeNull();
    expect(nearestExperimentAncestor(tree, "0003")).toBe("0002");
  });

  it("nearestExperimentAncestor：出発点で止まる（ファイル上で出発点に親が書かれていても、その先の実験は返さない）", () => {
    const tree = buildTree([n("0001", null), start("0002", "0001"), n("0003", "0002")]);
    expect(nearestExperimentAncestor(tree, "0003")).toBeNull();
  });

  it("nearestConfigAncestor：親が実験ならその実験、出発点ならその出発点", () => {
    const tree = buildTree([start("0001"), n("0002", "0001"), n("0003", "0002")]);
    expect(nearestConfigAncestor(tree, "0002")).toBe("0001");
    expect(nearestConfigAncestor(tree, "0003")).toBe("0002");
  });

  it("nearestConfigAncestor：issue を飛ばして、いちばん近い実験か出発点", () => {
    const tree = buildTree([start("0001"), n("0002", "0001"), issue("0003", "0002"), n("0004", "0003"), n("0005", null), issue("0006", "0005"), n("0007", "0006")]);
    expect(nearestConfigAncestor(tree, "0004")).toBe("0002");
    expect(nearestConfigAncestor(tree, "0007")).toBe("0005");
  });

  it("nearestConfigAncestor：出発点で止まる（その先の祖先は見ない）", () => {
    const tree = buildTree([n("0001", null), start("0002", "0001"), n("0003", "0002")]);
    expect(nearestConfigAncestor(tree, "0003")).toBe("0002");
  });

  it("nearestConfigAncestor：出発点自身・ルート・祖先に条件を持つノードが無い・無い id・循環は null", () => {
    const tree = buildTree([start("0001"), n("0002", null), issue("0003", null), n("0004", "0003"), n("0005", "0006"), n("0006", "0005")]);
    expect(nearestConfigAncestor(tree, "0001")).toBeNull();
    expect(nearestConfigAncestor(tree, "0002")).toBeNull();
    expect(nearestConfigAncestor(tree, "0004")).toBeNull();
    expect(nearestConfigAncestor(tree, "0099")).toBeNull();
    expect(nearestConfigAncestor(tree, "0005")).toBeNull();
  });
});
