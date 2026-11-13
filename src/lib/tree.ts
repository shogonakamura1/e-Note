/**
 * frontmatter の parent からツリーを組み立てる。純粋関数のみ。
 * 仕様は docs/architecture.md「5. フロントのロジック層」を参照。
 */
import type { ExperimentNode } from "./types";

export interface TreeNode {
  node: ExperimentNode;
  /** 表示上の親。parent が存在しない・循環しているときは null（ルート扱い）。 */
  parentId: string | null;
  /** id 昇順。 */
  childIds: string[];
  depth: number;
  /** frontmatter の parent が解決できなかった（存在しない id・循環）。 */
  isOrphan: boolean;
}

export interface TreeModel {
  rootIds: string[];
  byId: ReadonlyMap<string, TreeNode>;
  /** 深さ優先・前順。ツリー表示の行順。 */
  order: string[];
}

export interface TreePosition {
  x: number;
  y: number;
}

export interface TreeLayoutOptions {
  rowHeight: number;
  indent: number;
}

const DIGITS_ONLY = /^\d+$/;

/** 数字だけの id は数値順（桁数が違っても正しく並ぶ）、それ以外は文字列順。 */
function compareIds(a: string, b: string): number {
  if (DIGITS_ONLY.test(a) && DIGITS_ONLY.test(b)) {
    const diff = Number(a) - Number(b);
    if (diff !== 0) return diff;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 同じ id が複数あるときは最初の1件だけを残す。 */
function uniqueById(nodes: readonly ExperimentNode[]): ExperimentNode[] {
  const seen = new Set<string>();
  const result: ExperimentNode[] = [];
  for (const node of nodes) {
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    result.push(node);
  }
  return result.sort((a, b) => compareIds(a.id, b.id));
}

/** 解決できる親（存在し、自分自身でない）。無ければ undefined。 */
function resolveParents(nodes: readonly ExperimentNode[]): Map<string, string | undefined> {
  const ids = new Set(nodes.map((node) => node.id));
  const parents = new Map<string, string | undefined>();
  for (const node of nodes) {
    const parent = node.meta.parent;
    const valid = parent !== null && parent !== node.id && ids.has(parent);
    parents.set(node.id, valid ? parent : undefined);
  }
  return parents;
}

/** 親をたどって自分に戻ってくるノード（循環に含まれるノード）の id 集合。 */
function findCycleMembers(parents: ReadonlyMap<string, string | undefined>): Set<string> {
  const finished = new Set<string>();
  const members = new Set<string>();
  for (const start of parents.keys()) {
    const path: string[] = [];
    const onPath = new Set<string>();
    let current: string | undefined = start;
    while (current !== undefined && !finished.has(current) && !onPath.has(current)) {
      path.push(current);
      onPath.add(current);
      current = parents.get(current);
    }
    if (current !== undefined && onPath.has(current)) {
      for (const id of path.slice(path.indexOf(current))) members.add(id);
    }
    path.forEach((id) => finished.add(id));
  }
  return members;
}

/** 存在しない親・循環・重複 id があっても落ちずに全ノードを1回ずつ含める。 */
export function buildTree(nodes: readonly ExperimentNode[]): TreeModel {
  const unique = uniqueById(nodes);
  const parents = resolveParents(unique);
  const cycle = findCycleMembers(parents);
  const parentOf = (id: string): string | null =>
    cycle.has(id) ? null : (parents.get(id) ?? null);

  const children = new Map<string, string[]>();
  const rootIds: string[] = [];
  for (const { id } of unique) {
    const parent = parentOf(id);
    if (parent === null) rootIds.push(id);
    else children.set(parent, [...(children.get(parent) ?? []), id]);
  }

  const byId = new Map<string, TreeNode>();
  const order: string[] = [];
  const nodeById = new Map(unique.map((node) => [node.id, node]));
  const stack = [...rootIds].reverse().map((id) => ({ id, depth: 0 }));
  while (stack.length > 0) {
    const item = stack.pop();
    const node = item === undefined ? undefined : nodeById.get(item.id);
    if (item === undefined || node === undefined) continue;
    const childIds = children.get(item.id) ?? [];
    const parentId = parentOf(item.id);
    const isOrphan = parentId === null && node.meta.parent !== null;
    byId.set(item.id, { node, parentId, childIds, depth: item.depth, isOrphan });
    order.push(item.id);
    for (let i = childIds.length - 1; i >= 0; i -= 1) {
      stack.push({ id: childIds[i] ?? "", depth: item.depth + 1 });
    }
  }
  return { rootIds, byId, order };
}

/** ルートから id までの id 列（両端を含む）。id が無ければ空配列。 */
export function pathFromRoot(tree: TreeModel, id: string): string[] {
  const path: string[] = [];
  let current: TreeNode | undefined = tree.byId.get(id);
  while (current !== undefined && path.length <= tree.byId.size) {
    path.push(current.node.id);
    current = current.parentId === null ? undefined : tree.byId.get(current.parentId);
  }
  return path.reverse();
}

/** インデント型レイアウト。x = depth * indent, y = 行番号 * rowHeight。 */
export function layoutTree(
  tree: TreeModel,
  options: TreeLayoutOptions,
): Map<string, TreePosition> {
  const positions = new Map<string, TreePosition>();
  tree.order.forEach((id, row) => {
    const depth = tree.byId.get(id)?.depth ?? 0;
    positions.set(id, { x: depth * options.indent, y: row * options.rowHeight });
  });
  return positions;
}
