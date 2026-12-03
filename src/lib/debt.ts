/** 考察負債（スキップ中ノード）の集計。純粋関数のみ。 */
import type { ExperimentNode, SkipTriggerType } from "./types";

/** 再通知の条件の文言。画面と書き出しで同じものを使う。 */
export const SKIP_TRIGGER_LABELS: Readonly<Record<SkipTriggerType, string>> = {
  next_child: "次の子ノード作成時",
  presentation: "発表準備（書き出し）のとき",
  date: "指定した日",
  after_n_nodes: "指定ノード数が増えたとき",
  sibling_result: "兄弟ノードの結果が出たとき",
};

export type ReflectionSection = "gap" | "discussion";

/** 空のままの振り返り欄（予測とのズレ → 考察の順）。表示用。ゲートの判定はバックエンドの gate を使う。 */
export function missingReflection(node: ExperimentNode): ReflectionSection[] {
  const result: ReflectionSection[] = [];
  if (node.sections.gap.trim() === "") result.push("gap");
  if (node.sections.discussion.trim() === "") result.push("discussion");
  return result;
}

/** skip が記録されていて、まだ解消されていない。 */
export function hasActiveSkip(node: ExperimentNode): boolean {
  return node.meta.skip !== null && node.meta.skip.resolvedAt === null;
}

function skipTime(node: ExperimentNode): number {
  const time = Date.parse(node.meta.skip?.createdAt ?? "");
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function compareDebt(a: ExperimentNode, b: ExperimentNode): number {
  const timeA = skipTime(a);
  const timeB = skipTime(b);
  if (timeA !== timeB) return timeA < timeB ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** スキップ中ノード。古いスキップ順。出発点は考察の欄を持たないので、skip が書かれていても入れない。 */
export function listDebtNodes(nodes: readonly ExperimentNode[]): ExperimentNode[] {
  return nodes.filter((node) => node.meta.type !== "start" && hasActiveSkip(node)).sort(compareDebt);
}

/**
 * 書き出し（発表準備）の前に再通知するノード。
 * pathIds 上にあって「予測とのズレ」か「考察」が空の experiment ノード（スキップの有無は問わない）。
 */
export function listPresentationReminders(
  nodes: readonly ExperimentNode[],
  pathIds: readonly string[],
): ExperimentNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const result: ExperimentNode[] = [];
  for (const id of pathIds) {
    const node = byId.get(id);
    if (node === undefined || node.meta.type !== "experiment") continue;
    if (missingReflection(node).length > 0) result.push(node);
  }
  return result;
}
