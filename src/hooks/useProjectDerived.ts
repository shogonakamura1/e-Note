/**
 * スナップショットから都度計算する派生値（ツリー・親との diff・考察負債・やること・指標名）。
 * 計算はすべて src/lib/ の関数に任せ、同じスナップショットに対しては WeakMap で 1 回だけ計算する。
 */
import { diffConfigs, type ConfigDiffResult } from "../lib/configDiff";
import { listDebtNodes } from "../lib/debt";
import { summarizeRuns } from "../lib/stats";
import { listTodos, type TodoList } from "../lib/todo";
import { buildTree, nearestConfigAncestor, type TreeModel } from "../lib/tree";
import type { ExperimentNode, ProjectSnapshot } from "../lib/types";
import { useProjectStore } from "../state/projectStore";

export interface ProjectDerived {
  tree: TreeModel;
  byId: ReadonlyMap<string, ExperimentNode>;
  /**
   * 条件の diff の比較相手（issue を飛ばして、いちばん近い祖先の実験か出発点）の id。
   * issue・出発点・祖先に実験も出発点も無いとき（従来のルート実験）は null。
   */
  diffBase: ReadonlyMap<string, string | null>;
  /** 比較相手との config diff。issue・出発点・比較相手が無いときは null（画面は必須キーを見せる）。 */
  diffs: ReadonlyMap<string, ConfigDiffResult | null>;
  debtNodes: readonly ExperimentNode[];
  /** 手が止まっている実験（考察待ち・予測待ち・実行中）。 */
  todos: TodoList;
  /** プロジェクトのどこかの run に記録されている指標名（最初に現れた順）。 */
  metricNames: readonly string[];
  /** どれか 1 つの実験に結果がある。 */
  anyResults: boolean;
}

const cache = new WeakMap<ProjectSnapshot, ProjectDerived>();

/**
 * 比べる相手：いちばん近い祖先の実験か出発点（issue を飛ばす）。出発点の下の実験は出発点の config.yaml と比べる。
 * issue・出発点自身（ルートの実験と同じく比べる相手が無い）は null。ゲートを持つノードとは別（そちらは実験だけ）。
 */
function baseFor(node: ExperimentNode, tree: TreeModel): string | null {
  return node.meta.type === "experiment" ? nearestConfigAncestor(tree, node.id) : null;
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
  const derived: ProjectDerived = {
    tree,
    byId,
    diffBase,
    diffs,
    debtNodes: listDebtNodes(snapshot.nodes),
    todos: listTodos(snapshot.nodes),
    metricNames: summarizeRuns(snapshot.nodes.flatMap((n) => n.runs)).metricNames,
    anyResults: snapshot.nodes.some((n) => n.hasResults),
  };
  cache.set(snapshot, derived);
  return derived;
}

export function useProjectDerived(): ProjectDerived | null {
  const snapshot = useProjectStore((s) => s.snapshot);
  return snapshot ? deriveProject(snapshot) : null;
}
