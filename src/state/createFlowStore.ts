/**
 * ノードを作る流れ（docs/architecture.md 6.6）。作れるものは 3 種類：
 * - 実験：ゲートを持つノード（親が実験ならその親、親が issue ならその issue の親の実験）の gate を見る。
 *   required ならゲート → （スキップ入力）→ 作成フォーム。出発点の下の実験にはゲートが無い
 * - issue：いつでも書ける（ゲートなし）。すぐ issue の作成フォーム
 * - 出発点：新しい木の最初のノード（なぜここから始めるか）。親なし・ゲートなし。すぐ作成フォーム
 *
 * スキップはここに持っておくだけで、実験が作られるときに createNode の parentSkip で一緒に送る。
 * 途中でやめたら何も記録しない。
 */
import { create } from "zustand";
import { nearestExperimentAncestor } from "../lib/tree";
import type { ExperimentNode, ParentSkipInput } from "../lib/types";
import { deriveProject } from "../hooks/useProjectDerived";
import { flushPendingSaves } from "./pendingSaves";
import { useProjectStore } from "./projectStore";

export type CreateStep = "gate" | "skip" | "form";
export type CreateKind = "experiment" | "issue" | "start";

export interface CreateFlow {
  kind: CreateKind;
  /** null なら親なし（出発点・どの実験にも属さない issue）。 */
  parentId: string | null;
  /** ゲートを持つノード（実験を作るときだけ。無ければ null）。 */
  carrierId: string | null;
  step: CreateStep;
  parentSkip: ParentSkipInput | null;
}

interface CreateFlowState {
  flow: CreateFlow | null;
  /** ゲート判定の前の保存待ち。二度押しを防ぐ。 */
  preparing: boolean;
  setFlow: (flow: CreateFlow | null) => void;
  setPreparing: (preparing: boolean) => void;
}

export const useCreateFlowStore = create<CreateFlowState>((set) => ({
  flow: null,
  preparing: false,
  setFlow: (flow) => set({ flow }),
  setPreparing: (preparing) => set({ preparing }),
}));

/** 流れを始めたボタン。閉じたらここへフォーカスを戻す（body に落とさない）。 */
let returnFocus: HTMLElement | null = null;

/** 実験を作るときに考察を確かめる相手（3.3 のゲートを持つノード）。 */
export function gateCarrierOf(parentId: string | null): ExperimentNode | null {
  const snapshot = useProjectStore.getState().snapshot;
  if (!snapshot || parentId === null) return null;
  const { tree, byId } = deriveProject(snapshot);
  const parent = byId.get(parentId);
  if (!parent) return null;
  if (parent.meta.type === "experiment") return parent;
  // 出発点の下にはゲートが無い（ファイルで出発点に親が書かれていても、その先はたどらない）
  if (parent.meta.type === "start") return null;
  const carrier = nearestExperimentAncestor(tree, parentId);
  return carrier === null ? null : (byId.get(carrier) ?? null);
}

/** 保存を待ってから流れを始める。保存できない欄が残っていれば始めない。 */
async function begin(kind: CreateKind, parentId: string | null): Promise<void> {
  const flowStore = useCreateFlowStore.getState();
  if (flowStore.preparing || flowStore.flow) return;
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  flowStore.setPreparing(true);
  try {
    if (!(await flushPendingSaves())) return;
    const snapshot = useProjectStore.getState().snapshot;
    if (parentId !== null && !snapshot?.nodes.some((n) => n.id === parentId)) return;
    const carrier = kind === "experiment" ? gateCarrierOf(parentId) : null;
    const step: CreateStep = carrier?.gate === "required" ? "gate" : "form";
    useCreateFlowStore.getState().setFlow({ kind, parentId, carrierId: carrier?.id ?? null, step, parentSkip: null });
  } finally {
    useCreateFlowStore.getState().setPreparing(false);
  }
}

/** 「実験を作る」。parentId は実験か issue（issue から実験を生やす）か null（ルート）。 */
export function startCreateExperiment(parentId: string | null): Promise<void> {
  return begin("experiment", parentId);
}

/** 新しい木を始める（出発点を作る）。新しい木の入口はすべてこれ。 */
export function startCreateStart(): Promise<void> {
  return begin("start", null);
}

/** 「issue を書く」。parentId は実験か null（どの実験にも属さない issue）。ゲートはかけない。 */
export function startWriteIssue(parentId: string | null): Promise<void> {
  return begin("issue", parentId);
}

/**
 * 流れを閉じる。restore: true なら始めたボタンへフォーカスを戻す
 * （「考察を書く」のように別の欄へ移すとき・作成後にページが変わるときは false）。
 */
export function closeCreateFlow(options: { restore?: boolean } = {}): void {
  useCreateFlowStore.getState().setFlow(null);
  const target = returnFocus;
  returnFocus = null;
  if ((options.restore ?? true) && target) {
    window.requestAnimationFrame(() => {
      if (target.isConnected) target.focus({ preventScroll: true });
    });
  }
}

export function goToStep(step: CreateStep, parentSkip?: ParentSkipInput | null): void {
  const { flow, setFlow } = useCreateFlowStore.getState();
  if (!flow) return;
  setFlow({ ...flow, step, parentSkip: parentSkip === undefined ? flow.parentSkip : parentSkip });
}
