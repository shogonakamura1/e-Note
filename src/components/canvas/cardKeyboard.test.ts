import { describe, expect, it } from "vitest";
import { makeNode } from "../../lib/testFixtures";
import { buildTree } from "../../lib/tree";
import { keyToDirection, neighborCard } from "./cardKeyboard";

const tree = buildTree([
  makeNode({ id: "0001" }),
  makeNode({ id: "0002", parent: "0001" }),
  makeNode({ id: "0003", parent: "0001" }),
  makeNode({ id: "0004", parent: "0002" }),
  makeNode({ id: "0005" }),
]);

describe("neighborCard", () => {
  it("← 親、→ 最初の子、↑↓ 兄弟", () => {
    expect(neighborCard(tree, "0004", "parent")).toBe("0002");
    expect(neighborCard(tree, "0001", "child")).toBe("0002");
    expect(neighborCard(tree, "0002", "next")).toBe("0003");
    expect(neighborCard(tree, "0003", "prev")).toBe("0002");
  });

  it("端では動かない。ルートどうしは兄弟として行き来できる", () => {
    expect(neighborCard(tree, "0001", "parent")).toBeNull();
    expect(neighborCard(tree, "0003", "next")).toBeNull();
    expect(neighborCard(tree, "0001", "next")).toBe("0005");
  });

  it("矢印キー以外は扱わない", () => {
    expect(keyToDirection("ArrowLeft")).toBe("parent");
    expect(keyToDirection("Backspace")).toBeNull();
  });
});
