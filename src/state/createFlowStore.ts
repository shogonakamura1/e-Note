/**
 * 子ノードを作る流れ（docs/architecture.md 6.6）：ゲート → （スキップ入力）→ 作成フォーム。
 * スキップはここに持っておくだけで、子ノードが作られるときに createNode の parentSkip で一緒に送る。
 * 途中でやめたら何も記録しない。
 */
import { create } from "zustand";
import type { ParentSkipInput } from "../lib/types";
import { flushPendingSaves } from "./pendingSaves";
import { useProjectStore } from "./projectStore";

export type CreateStep = "gate" | "skip" | "form";

export interface CreateFlow {
  /** null ならルート（最初のノード）を作る。 */
  parentId: string | null;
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

/** 「子ノードを作る」。未保存の入力を保存し終えてから、最新のスナップショットで親の gate を見る。 */
export async function startCreateChild(parentId: string | null): Promise<void> {
  const flowStore = useCreateFlowStore.getState();
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (flowStore.preparing || flowStore.flow) return;
  flowStore.setPreparing(true);
  try {
    const saved = await flushPendingSaves();
    if (!saved) return;
    const parent =
      parentId === null
        ? null
        : useProjectStore.getState().snapshot?.nodes.find((n) => n.id === parentId) ?? null;
    if (parentId !== null && !parent) return;
    const step: CreateStep = parent?.gate === "required" ? "gate" : "form";
    useCreateFlowStore.getState().setFlow({ parentId, step, parentSkip: null });
  } finally {
    useCreateFlowStore.getState().setPreparing(false);
  }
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
