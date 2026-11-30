/**
 * スナップショットから都度計算する派生値（ツリー・親との diff・考察負債）。
 * 計算はすべて src/lib/ の関数に任せ、同じスナップショットに対しては WeakMap で 1 回だけ計算する。
 */
import { diffConfigs, type ConfigDiffResult } from "../lib/configDiff";
import { listDebtNodes } from "../lib/debt";
import { buildTree, nearestExperimentAncestor, type TreeModel } from "../lib/tree";
import type { ExperimentNode, ProjectSnapshot } from "../lib/types";
import { useProjectStore } from "../state/projectStore";

export interface ProjectDerived {
  tree: TreeModel;
  byId: ReadonlyMap<string, ExperimentNode>;
  /** 条件の diff の比較相手（いちばん近い祖先の実験）の id。issue・祖先に実験が無いときは null。 */
  diffBase: ReadonlyMap<string, string | null>;
  /** 比較相手との config diff。issue・比較相手が無いときは null。 */
  diffs: ReadonlyMap<string, ConfigDiffResult | null>;
  debtNodes: readonly ExperimentNode[];
}

const cache = new WeakMap<ProjectSnapshot, ProjectDerived>();

/** 比べる相手：いちばん近い祖先の実験（issue を飛ばす）。issue 自身・祖先に実験が無いときは null。 */
function baseFor(node: ExperimentNode, tree: TreeModel): string | null {
  return node.meta.type === "experiment" ? nearestExperimentAncestor(tree, node.id) : null;
}

function diffFor(
  node: ExperimentNode,
  baseId: string | null,
  byId: ReadonlyMap<string, ExperimentNode>,
  snapshot: ProjectSnapshot,
): ConfigDiffResult | null {
  const base = baseId === null ? undefined : byId.get(baseId);
  return base ? diffConfigs(base.config, node.config, snapshot.template) : null;
}

export function deriveProject(snapshot: ProjectSnapshot): ProjectDerived {
  const hit = cache.get(snapshot);
  if (hit) return hit;
  const tree = buildTree(snapshot.nodes);
  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const diffBase = new Map(snapshot.nodes.map((n) => [n.id, baseFor(n, tree)]));
  const diffs = new Map(snapshot.nodes.map((n) => [n.id, diffFor(n, diffBase.get(n.id) ?? null, byId, snapshot)]));
  const derived: ProjectDerived = { tree, byId, diffBase, diffs, debtNodes: listDebtNodes(snapshot.nodes) };
  cache.set(snapshot, derived);
  return derived;
}

export function useProjectDerived(): ProjectDerived | null {
  const snapshot = useProjectStore((s) => s.snapshot);
  return snapshot ? deriveProject(snapshot) : null;
}
