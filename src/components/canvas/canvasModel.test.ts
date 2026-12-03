import { describe, expect, it } from "vitest";
import { makeNode } from "../../lib/testFixtures";
import { buildTree } from "../../lib/tree";
import { NEW_ROOT_SLOT, ROOT_GAP, buildFlow, computeLayout, contentBounds, newRootSlotPosition, sizeResolver } from "./canvasModel";

const nodes = [
  makeNode({ id: "0001" }),
  makeNode({ id: "0002", parent: "0001" }),
  makeNode({ id: "0003", parent: "0001" }),
];
const tree = buildTree(nodes);
const view = { width: 1440, height: 854 };
const sizes = {
  "0001": { width: 288, height: 160, open: false },
  "0002": { width: 288, height: 160, open: false },
  "0003": { width: 880, height: 700, open: true },
};
const layout = computeLayout(tree, sizeResolver(sizes, "0003", view));

describe("buildFlow", () => {
  it("開いたカードを配列の先頭に置く（並び順が変わっても開いたカードの DOM を動かさない）", () => {
    const { nodes: flow } = buildFlow(tree, layout, new Map(), "0003", sizes);
    expect(flow[0].id).toBe("0003");
    expect(flow.map((n) => n.id).sort()).toEqual(["0001", "0002", "0003"]);
  });

  it("位置・開閉・大きさが変わらないノードは前回のオブジェクトを使い回す", () => {
    const first = buildFlow(tree, layout, new Map(), "0003", sizes);
    const second = buildFlow(tree, layout, new Map(), "0003", sizes, first.nodes);
    expect(second.nodes[0]).toBe(first.nodes[0]);
    const moved = new Map(layout);
    moved.set("0002", { x: 1, y: 2 });
    const third = buildFlow(tree, moved, new Map(), "0003", sizes, second.nodes);
    expect(third.nodes.find((n) => n.id === "0002")).not.toBe(second.nodes.find((n) => n.id === "0002"));
    expect(third.nodes.find((n) => n.id === "0001")).toBe(second.nodes.find((n) => n.id === "0001"));
  });
});

describe("新しい出発点の枠", () => {
  const layout = new Map([
    ["0001", { x: 0, y: 0 }],
    ["0002", { x: 400, y: 0 }],
    ["0003", { x: 400, y: 200 }],
  ]);
  const sizeOf = () => ({ width: 300, height: 150 });

  it("木全体の下、ルートの列に置く", () => {
    expect(newRootSlotPosition({ minX: 0, minY: 0, width: 700, height: 350 })).toEqual({ x: 0, y: 350 + ROOT_GAP });
  });

  it("カードと枠を合わせた範囲を返す（拡大縮小・移動の範囲に使う）", () => {
    expect(contentBounds(layout, sizeOf)).toEqual({ minX: 0, minY: 0, width: 700, height: 350 + ROOT_GAP + NEW_ROOT_SLOT.height });
  });

  it("カードが無ければ null", () => {
    expect(contentBounds(new Map(), sizeOf)).toBeNull();
  });
});
