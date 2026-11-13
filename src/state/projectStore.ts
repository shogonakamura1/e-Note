/**
 * 開いているプロジェクトの状態。スナップショットはバックエンドから来たものを丸ごと置き換えるだけで、
 * 中身を別のストアに複製しない（派生値はコンポーネント側で useMemo）。
 */
import { create } from "zustand";
import type { PredictionState, ProjectSnapshot, RecentProject } from "../lib/types";
import { loadSelected, saveSelected } from "./persist";

export type Phase = "booting" | "welcome" | "open";

interface ProjectState {
  phase: Phase;
  snapshot: ProjectSnapshot | null;
  selectedId: string | null;
  recent: readonly RecentProject[];
  /** いま予測がロックされたノード（日付印を 1 回だけ押す）。 */
  freshLocks: Readonly<Record<string, true>>;
  /**
   * 最後に適用したスナップショットの revision。snapshot とは別に持ち、閉じても戻さない
   * （閉じた直後に届いた古いイベントでプロジェクトが再表示されないように）。
   */
  lastRevision: number;
  setPhase: (phase: Phase) => void;
  setRecent: (recent: readonly RecentProject[]) => void;
  applySnapshot: (snapshot: ProjectSnapshot, selectId?: string | null) => void;
  clearProject: () => void;
  setSelected: (id: string | null) => void;
  consumeFreshLock: (id: string) => void;
}

const LOCKED_STATES: readonly PredictionState[] = ["locked", "missing"];

/** 前のスナップショットで open だったノードが、新しいスナップショットでロックされたか。 */
export function detectFreshLocks(
  prev: ProjectSnapshot | null,
  next: ProjectSnapshot,
): string[] {
  if (!prev || prev.root !== next.root) return [];
  const before = new Map(prev.nodes.map((n) => [n.id, n.predictionState]));
  return next.nodes
    .filter((n) => before.get(n.id) === "open" && LOCKED_STATES.includes(n.predictionState))
    .map((n) => n.id);
}

/** 選択を有効なノードに保つ：指定 → いまの選択 → 覚えていた選択 → 先頭。 */
export function resolveSelection(
  snapshot: ProjectSnapshot,
  wanted: string | null | undefined,
  current: string | null,
): string | null {
  const ids = new Set(snapshot.nodes.map((n) => n.id));
  for (const candidate of [wanted, current, loadSelected(snapshot.root)]) {
    if (candidate && ids.has(candidate)) return candidate;
  }
  return snapshot.nodes[0]?.id ?? null;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  phase: "booting",
  snapshot: null,
  selectedId: null,
  recent: [],
  freshLocks: {},
  lastRevision: Number.NEGATIVE_INFINITY,
  setPhase: (phase) => set({ phase }),
  setRecent: (recent) => set({ recent }),
  applySnapshot: (snapshot, selectId) => {
    const { snapshot: prev, selectedId, freshLocks, lastRevision } = get();
    // 応答とイベントは届く順が前後しうる。手元より古いものは捨てる（状態を巻き戻さない）。
    // ただし「このノードを選ぶ」という指定は、手元のスナップショットにそのノードがあれば活かす
    if (snapshot.revision < lastRevision) {
      if (prev && selectId && prev.nodes.some((n) => n.id === selectId)) get().setSelected(selectId);
      return;
    }
    const sameProject = prev?.root === snapshot.root;
    const selected = resolveSelection(snapshot, selectId, sameProject ? selectedId : null);
    const fresh = detectFreshLocks(prev, snapshot);
    const nextLocks = fresh.length === 0 ? freshLocks : { ...freshLocks, ...Object.fromEntries(fresh.map((id) => [id, true as const])) };
    if (selected !== null) saveSelected(snapshot.root, selected);
    set({
      snapshot,
      selectedId: selected,
      phase: "open",
      freshLocks: sameProject ? nextLocks : {},
      lastRevision: snapshot.revision,
    });
  },
  clearProject: () => set({ snapshot: null, selectedId: null, freshLocks: {}, phase: "welcome" }),
  setSelected: (id) => {
    const { snapshot } = get();
    if (snapshot && id !== null) saveSelected(snapshot.root, id);
    set({ selectedId: id });
  },
  consumeFreshLock: (id) =>
    set((s) => {
      if (!s.freshLocks[id]) return s;
      const rest = { ...s.freshLocks };
      delete rest[id];
      return { freshLocks: rest };
    }),
}));

export function useSnapshot(): ProjectSnapshot | null {
  return useProjectStore((s) => s.snapshot);
}
