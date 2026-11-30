/**
 * 「やること」：手が止まっている実験ノードの一覧。数日空けて戻ってきたときに、どこから再開するかを示す。
 * 純粋関数のみ。ゲート・ステータスの判定はバックエンドの値（hasResults・status）をそのまま使う。
 *
 * スキップ中（考察負債）のノードは考察負債の一覧に任せ、ここには出さない。
 */
import { hasActiveSkip, missingReflection } from "./debt";
import type { ExperimentNode } from "./types";

export interface TodoList {
  /** 結果は出たが「予測とのズレ」か「考察」が空。 */
  reflect: ExperimentNode[];
  /** 結果がまだ無く、予測も空（結果が入る前に書かないと「予測なし」になる）。 */
  predict: ExperimentNode[];
  /** 実行中（結果待ち）。予測が空のものは predict に入れ、ここには重ねない。 */
  running: ExperimentNode[];
  /** 上の 3 つの合計（重なりは無い）。 */
  total: number;
}

const isExperiment = (node: ExperimentNode): boolean => node.meta.type === "experiment";

const needsReflection = (node: ExperimentNode): boolean =>
  node.hasResults && missingReflection(node).length > 0 && !hasActiveSkip(node);

/** 結果を待っている段階（下書き・予定・実行中）。結果なしで閉じたノード（skipped など）は含めない。 */
const BEFORE_RESULTS: ReadonlySet<string> = new Set(["draft", "planned", "running"]);

const needsPrediction = (node: ExperimentNode): boolean =>
  !node.hasResults && BEFORE_RESULTS.has(node.meta.status) && node.sections.prediction.trim() === "";

const isRunning = (node: ExperimentNode): boolean => !node.hasResults && node.meta.status === "running";

/** 各一覧は入力の順（スナップショットは id の昇順）。 */
export function listTodos(nodes: readonly ExperimentNode[]): TodoList {
  const experiments = nodes.filter(isExperiment);
  const reflect = experiments.filter(needsReflection);
  const predict = experiments.filter(needsPrediction);
  const running = experiments.filter((node) => isRunning(node) && !needsPrediction(node));
  return { reflect, predict, running, total: reflect.length + predict.length + running.length };
}
