/**
 * frontmatter の parent からツリーを組み立てる。純粋関数のみ。
 * 仕様は docs/architecture.md「5. フロントのロジック層」を参照。
 */
import type { ExperimentNode, NodeType } from "./types";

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

/**
 * id の親からたどって、issue を飛ばし、最初に `accept` を満たすノードの id。
 * 出発点（start）は木の始まりなので、そこで止まる（その先の祖先は見ない）。循環していても止まる。
 */
function walkAncestors(tree: TreeModel, id: string, accept: (type: NodeType) => boolean): string | null {
  let current = tree.byId.get(id)?.parentId ?? null;
  let guard = 0;
  while (current !== null && guard <= tree.byId.size) {
    const item = tree.byId.get(current);
    if (!item) return null;
    const type = item.node.meta.type;
    if (accept(type)) return current;
    if (type === "start") return null;
    current = item.parentId;
    guard += 1;
  }
  return null;
}

/**
 * id の親からたどって最初の experiment の id（issue を飛ばす。出発点で止まる）。無ければ null。
 * ゲートを持つノード（考察を確かめる相手）に使う。出発点の下の最初の実験には null（ゲートが無い）。
 */
export function nearestExperimentAncestor(tree: TreeModel, id: string): string | null {
  return walkAncestors(tree, id, (type) => type === "experiment");
}

/**
 * id の親からたどって最初の experiment か出発点（start）の id（issue を飛ばす）。無ければ null。
 * config.yaml を持つノードのうちいちばん近いもの。条件の diff の比較相手、書き出しの「条件」に使う。
 */
export function nearestConfigAncestor(tree: TreeModel, id: string): string | null {
  return walkAncestors(tree, id, (type) => type === "experiment" || type === "start");
}

export interface CardSize {
  width: number;
  height: number;
}

export interface CanvasLayoutOptions {
  /** 列（深さ）と列のあいだ。 */
  columnGap: number;
  /** 兄弟（同じ親の子の部分木）のあいだ。 */
  rowGap: number;
  /** ルートの部分木どうしのあいだ。 */
  rootGap: number;
}

/** 深さごとの列の左端。列の幅はその深さのカードの最大幅。 */
function columnXs(tree: TreeModel, sizeOf: (id: string) => CardSize, gap: number): number[] {
  const widths: number[] = [];
  for (const [id, item] of tree.byId) {
    widths[item.depth] = Math.max(widths[item.depth] ?? 0, sizeOf(id).width);
  }
  const xs: number[] = [];
  let x = 0;
  for (let depth = 0; depth < widths.length; depth += 1) {
    xs[depth] = x;
    x += (widths[depth] ?? 0) + gap;
  }
  return xs;
}

/**
 * キャンバスの配置（docs/architecture.md 5 章）。親の右に子、親は自分の部分木の上端、
 * 兄弟は前の兄弟の部分木の下端＋間隔から。複数のルートは上下に積む。
 * 深さ優先の前順に置いていくので、大きさが変わったカードより前（上）と浅い列（左）は動かない。
 */
export function layoutCanvas(
  tree: TreeModel,
  sizeOf: (id: string) => CardSize,
  options: CanvasLayoutOptions,
): Map<string, TreePosition> {
  const xs = columnXs(tree, sizeOf, options.columnGap);
  const positions = new Map<string, TreePosition>();
  /** 置き終えたところまでの部分木の下端。 */
  const bottom = new Map<string, number>();
  const prevSibling = new Map<string, string>();
  const link = (ids: readonly string[]) => ids.forEach((id, i) => i > 0 && prevSibling.set(id, ids[i - 1] ?? ""));
  link(tree.rootIds);
  for (const item of tree.byId.values()) link(item.childIds);

  for (const id of tree.order) {
    const item = tree.byId.get(id);
    if (item === undefined) continue;
    const prev = prevSibling.get(id);
    const gap = item.parentId === null ? options.rootGap : options.rowGap;
    const parentY = item.parentId === null ? 0 : (positions.get(item.parentId)?.y ?? 0);
    const y = prev === undefined ? parentY : (bottom.get(prev) ?? 0) + gap;
    positions.set(id, { x: xs[item.depth] ?? 0, y });
    const end = y + sizeOf(id).height;
    // 自分と祖先の「部分木の下端」を伸ばす
    let cursor: string | null = id;
    let guard = 0;
    while (cursor !== null && guard <= tree.byId.size) {
      bottom.set(cursor, Math.max(bottom.get(cursor) ?? end, end));
      cursor = tree.byId.get(cursor)?.parentId ?? null;
      guard += 1;
    }
  }
  return positions;
}
