/**
 * 開いているプロジェクトの状態。スナップショットはバックエンドから来たものを丸ごと置き換えるだけで、
 * 中身を別のストアに複製しない（派生値はコンポーネント側で useMemo）。
 */
import { create } from "zustand";
import type { PredictionState, ProjectSnapshot, RecentProject } from "../lib/types";
import { loadLastOpened, loadOpened, saveLastOpened, saveOpened } from "./persist";

export type Phase = "booting" | "welcome" | "open";

interface ProjectState {
  phase: Phase;
  snapshot: ProjectSnapshot | null;
  /** いま開いているカード（開くのは 1 枚ずつ）。閉じていれば null。 */
  openId: string | null;
  /** 最後に開いたカード。閉じても残る（書き出しの対象）。 */
  lastOpenedId: string | null;
  /**
   * 開いていたのに、外部の変更で一時的に読めなくなった（スナップショットから消えた）ノード。
   * ほかのカードを開かないまま戻ってきたら、開き直す。
   */
  missingOpenId: string | null;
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
  /** openId を渡すと、そのカードを開く（作成直後など）。 */
  applySnapshot: (snapshot: ProjectSnapshot, openId?: string | null) => void;
  clearProject: () => void;
  /** 開くカードを変える（null で閉じる）。保存待ちは呼ぶ側（projectActions の openCard / closeCard）。 */
  setOpen: (id: string | null) => void;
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

export interface OpenState {
  openId: string | null;
  lastOpenedId: string | null;
  missingOpenId: string | null;
}

/**
 * スナップショットが変わったときの開閉：指定 → 同じプロジェクトなら今の状態 → 別のプロジェクトなら覚えていた状態。
 * 同じプロジェクトで開いていたノードが消えたら閉じるが、missingOpenId に覚えておき、戻ってきたら開き直す。
 */
export function resolveOpenState(
  snapshot: ProjectSnapshot,
  wanted: string | null | undefined,
  current: OpenState | null,
): OpenState {
  const ids = new Set(snapshot.nodes.map((n) => n.id));
  const keep = (id: string | null | undefined) => (id && ids.has(id) ? id : null);
  const base = current ?? {
    openId: loadOpened(snapshot.root),
    lastOpenedId: loadLastOpened(snapshot.root),
    missingOpenId: null,
  };
  const openId = keep(wanted) ?? keep(base.openId) ?? (base.openId === null ? keep(base.missingOpenId) : null);
  const vanished = current !== null && current.openId !== null && !ids.has(current.openId) ? current.openId : null;
  const missingOpenId = openId !== null ? null : (vanished ?? (base.openId === null ? base.missingOpenId : null));
  return { openId, lastOpenedId: openId ?? keep(base.lastOpenedId), missingOpenId };
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  phase: "booting",
  snapshot: null,
  openId: null,
  lastOpenedId: null,
  missingOpenId: null,
  recent: [],
  freshLocks: {},
  lastRevision: Number.NEGATIVE_INFINITY,
  setPhase: (phase) => set({ phase }),
  setRecent: (recent) => set({ recent }),
  applySnapshot: (snapshot, wantedOpen) => {
    const { snapshot: prev, openId, lastOpenedId, missingOpenId, freshLocks, lastRevision } = get();
    // 応答とイベントは届く順が前後しうる。手元より古いものは捨てる（状態を巻き戻さない）。
    // ただし「このノードを選ぶ」という指定は、手元のスナップショットにそのノードがあれば活かす
    if (snapshot.revision < lastRevision) {
      if (prev && wantedOpen && prev.nodes.some((n) => n.id === wantedOpen)) get().setOpen(wantedOpen);
      return;
    }
    const sameProject = prev?.root === snapshot.root;
    const open = resolveOpenState(snapshot, wantedOpen, sameProject ? { openId, lastOpenedId, missingOpenId } : null);
    const fresh = detectFreshLocks(prev, snapshot);
    const nextLocks = fresh.length === 0 ? freshLocks : { ...freshLocks, ...Object.fromEntries(fresh.map((id) => [id, true as const])) };
    // 一時的に読めないだけのノードを「閉じた」として覚え直さない（戻ってきたら開き直すため）
    if (open.missingOpenId === null) {
      saveOpened(snapshot.root, open.openId);
      saveLastOpened(snapshot.root, open.lastOpenedId);
    }
    set({
      snapshot,
      ...open,
      phase: "open",
      freshLocks: sameProject ? nextLocks : {},
      lastRevision: snapshot.revision,
    });
  },
  clearProject: () =>
    set({ snapshot: null, openId: null, lastOpenedId: null, missingOpenId: null, freshLocks: {}, phase: "welcome" }),
  setOpen: (id) => {
    const { snapshot, lastOpenedId } = get();
    const last = id ?? lastOpenedId;
    if (snapshot) {
      saveOpened(snapshot.root, id);
      saveLastOpened(snapshot.root, last);
    }
    // 自分で開く・閉じるを選んだら、消えていたカードを開き直す予定は取り消す
    set({ openId: id, lastOpenedId: last, missingOpenId: null });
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
