/**
 * スナップショットから都度計算する派生値（ツリー・親との diff・考察負債）。
 * 計算はすべて src/lib/ の関数に任せ、同じスナップショットに対しては WeakMap で 1 回だけ計算する。
 */
import { diffConfigs, type ConfigDiffResult } from "../lib/configDiff";
import { listDebtNodes } from "../lib/debt";
import { buildTree, type TreeModel } from "../lib/tree";
import type { ExperimentNode, ProjectSnapshot } from "../lib/types";
import { useProjectStore } from "../state/projectStore";

export interface ProjectDerived {
  tree: TreeModel;
  byId: ReadonlyMap<string, ExperimentNode>;
  /** 親（表示上の親）との config diff。ルート・疑問ノード・親が疑問ノードのときは null。 */
  diffs: ReadonlyMap<string, ConfigDiffResult | null>;
  debtNodes: readonly ExperimentNode[];
}

const cache = new WeakMap<ProjectSnapshot, ProjectDerived>();

function diffFor(
  node: ExperimentNode,
  tree: TreeModel,
  byId: ReadonlyMap<string, ExperimentNode>,
  snapshot: ProjectSnapshot,
): ConfigDiffResult | null {
  if (node.meta.type !== "experiment") return null;
  const parentId = tree.byId.get(node.id)?.parentId ?? null;
  const parent = parentId === null ? undefined : byId.get(parentId);
  if (!parent || parent.meta.type !== "experiment") return null;
  return diffConfigs(parent.config, node.config, snapshot.template);
}

export function deriveProject(snapshot: ProjectSnapshot): ProjectDerived {
  const hit = cache.get(snapshot);
  if (hit) return hit;
  const tree = buildTree(snapshot.nodes);
  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const diffs = new Map(snapshot.nodes.map((n) => [n.id, diffFor(n, tree, byId, snapshot)]));
  const derived: ProjectDerived = { tree, byId, diffs, debtNodes: listDebtNodes(snapshot.nodes) };
  cache.set(snapshot, derived);
  return derived;
}

export function useProjectDerived(): ProjectDerived | null {
  const snapshot = useProjectStore((s) => s.snapshot);
  return snapshot ? deriveProject(snapshot) : null;
}

export function useSelectedNode(): ExperimentNode | null {
  const snapshot = useProjectStore((s) => s.snapshot);
  const selectedId = useProjectStore((s) => s.selectedId);
  if (!snapshot || selectedId === null) return null;
  return deriveProject(snapshot).byId.get(selectedId) ?? null;
}
