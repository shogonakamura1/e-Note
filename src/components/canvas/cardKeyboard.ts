/**
 * 閉じたカードのキーボード操作：← 親、→ 最初の子、↑↓ 兄弟（同じ親の子。ルートどうしも兄弟とみなす）。
 * Enter / Space はボタンの既定動作で開く。開いたカードの中では使わない（閉じたカードにだけ付ける）。
 */
import type { TreeModel } from "../../lib/tree";

export type CardDirection = "parent" | "child" | "prev" | "next";

export function keyToDirection(key: string): CardDirection | null {
  if (key === "ArrowLeft") return "parent";
  if (key === "ArrowRight") return "child";
  if (key === "ArrowUp") return "prev";
  if (key === "ArrowDown") return "next";
  return null;
}

export function neighborCard(tree: TreeModel, id: string, direction: CardDirection): string | null {
  const item = tree.byId.get(id);
  if (!item) return null;
  if (direction === "parent") return item.parentId;
  if (direction === "child") return item.childIds[0] ?? null;
  const siblings = item.parentId === null ? tree.rootIds : (tree.byId.get(item.parentId)?.childIds ?? []);
  const i = siblings.indexOf(id);
  return siblings[direction === "prev" ? i - 1 : i + 1] ?? null;
}
