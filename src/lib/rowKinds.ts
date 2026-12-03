/**
 * 条件・結果の欄に出すブロック（2026-12-03）。純粋関数のみ。画面と書き出しで同じ規則を使う。
 * 1 つの欄に複数のブロックが並ぶことがある。文章のブロックはここでは決めない（中身があれば出す）。
 * - 条件：差分のブロックは kinds.conditions が config のとき。文章のブロックは `## 条件` に中身があるとき
 * - 結果：数値のブロックは kinds.results が runs のとき、または none で runs/ に run があるとき（text は「数値を切った」）。
 *   文章のブロックは summary.md に中身があるとき
 */
import type { ExperimentNode } from "./types";

/** 条件の欄に、config.yaml と比較相手との差分のブロックを出すか。 */
export function showConfigBlock(node: ExperimentNode): boolean {
  return node.meta.kinds.conditions === "config";
}

/** 結果の欄に、runs/ の数値のブロック（表と図）を出すか。結果待ちの run も run として数える。 */
export function showRunsBlock(node: ExperimentNode): boolean {
  const kind = node.meta.kinds.results;
  return kind === "runs" || (kind === "none" && node.runs.length > 0);
}
