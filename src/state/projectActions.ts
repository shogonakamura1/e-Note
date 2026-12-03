/**
 * バックエンドを呼んで状態を更新する操作。エラーはトーストに出す（握りつぶさない）。
 * 呼ぶ側が続きを判断できるよう、成功したかを返す。
 */
import { api } from "../lib/api";
import type { ProjectSnapshot } from "../lib/types";
import { flushPendingSaves } from "./pendingSaves";
import { useProjectStore } from "./projectStore";
import { notify, reportError } from "./toastStore";

const store = () => useProjectStore.getState();

let unlisten: (() => void) | null = null;

async function ensureListening(): Promise<void> {
  if (unlisten) return;
  unlisten = await api.onProjectChanged((snapshot) => {
    // 監視は開いているプロジェクトにだけ張られる。閉じたあと・別のプロジェクトのイベントは古いので捨てる
    const current = store().snapshot;
    if (current === null || current.root !== snapshot.root) return;
    store().applySnapshot(snapshot);
  });
}

export async function refreshRecent(): Promise<void> {
  try {
    store().setRecent(await api.listRecentProjects());
  } catch (error) {
    reportError(error);
  }
}

/** 起動時：開いていればそれ → 最近開いたうち最新のフォルダが存在すれば開く → 開始画面。 */
export async function boot(): Promise<void> {
  try {
    await ensureListening();
    const current = await api.getSnapshot();
    if (current) {
      store().applySnapshot(current);
      return;
    }
    const recent = await api.listRecentProjects();
    store().setRecent(recent);
    const latest = recent.find((r) => r.exists);
    if (latest && (await openProject(latest.path))) return;
  } catch (error) {
    reportError(error);
  }
  store().setPhase("welcome");
}

/** 保存できずに残った欄があれば false（トーストで知らせ、下書きは画面に残す）。 */
export async function openProject(path: string): Promise<boolean> {
  try {
    if (!(await flushPendingSaves())) return false;
    await ensureListening();
    const snapshot = await api.openProject(path);
    store().applySnapshot(snapshot);
    void refreshRecent();
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

export async function pickAndOpenProject(): Promise<boolean> {
  try {
    const path = await api.pickProjectFolder();
    return path === null ? false : await openProject(path);
  } catch (error) {
    reportError(error);
    return false;
  }
}

export async function closeProject(): Promise<boolean> {
  try {
    if (!(await flushPendingSaves())) return false;
    await api.closeProject();
    store().clearProject();
    await refreshRecent();
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

export async function forgetRecent(path: string): Promise<void> {
  try {
    store().setRecent(await api.forgetRecentProject(path));
  } catch (error) {
    reportError(error);
  }
}

/** 閉じたカードにフォーカスを戻す（描き直し・測り直しを待ってから。数フレームまで試す）。 */
export function focusCard(id: string, attempts = 20): void {
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`);
    // React Flow は大きさが変わったノードを測り直すあいだ visibility: hidden にする。そのあいだは focus が効かない
    el?.focus({ preventScroll: true });
    if (document.activeElement !== el && attempts > 0) focusCard(id, attempts - 1);
  });
}

/**
 * カードを開く（開くのは 1 枚ずつ）。いま開いているカードの保留中の保存を待ち、
 * 保存できない欄が残っていれば開かない（false）。docs/architecture.md 6.4・6.7。
 */
export async function openCard(id: string, options: { focus?: boolean } = {}): Promise<boolean> {
  if (store().openId === id) return true;
  const root = store().snapshot?.root ?? null;
  if (!(await flushPendingSaves())) return false;
  // 待っているあいだにプロジェクトが変わった・ノードが消えたら開かない
  const now = store().snapshot;
  if (now === null || now.root !== root || !now.nodes.some((n) => n.id === id)) return false;
  store().setOpen(id);
  if (options.focus ?? true) focusOpenCard(id);
  return true;
}

/** 開いたカードの見出し（region）へフォーカスを移す。body に落とさない。 */
export function focusOpenCard(id: string, attempts = 20): void {
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`.open-card[data-open-id="${CSS.escape(id)}"]`);
    el?.focus({ preventScroll: true });
    if (document.activeElement !== el && attempts > 0) focusOpenCard(id, attempts - 1);
  });
}

/** 開いているカードを閉じる。保存できない欄が残っていれば閉じない（false）。閉じたらそのカードへフォーカスを戻す。 */
export async function closeCard(): Promise<boolean> {
  const id = store().openId;
  if (id === null) return true;
  if (!(await flushPendingSaves())) return false;
  // 待っているあいだに別のカードが開かれていたら、そちらは閉じない
  if (store().openId !== id) return true;
  store().setOpen(null);
  focusCard(id);
  return true;
}

/** 変更系コマンドを呼び、返ったスナップショットで置き換える。失敗はトースト。 */
export async function runCommand(
  command: () => Promise<ProjectSnapshot>,
  options: { rethrow?: boolean } = {},
): Promise<boolean> {
  try {
    store().applySnapshot(await command());
    return true;
  } catch (error) {
    if (options.rethrow) throw error;
    reportError(error);
    return false;
  }
}

/** すでに状態へ反映するところまで含んだ保存を実行する。失敗はトースト。 */
export async function runSave(save: () => Promise<void>): Promise<boolean> {
  try {
    await save();
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

/**
 * ノードを消す（フォルダはゴミ箱へ。子は消したノードの親につなぎ直す）。保存できない欄が残っていれば消さない。
 * 消したノードを開いていたら閉じる。
 */
export async function deleteNode(id: string): Promise<boolean> {
  const root = store().snapshot?.root ?? null;
  if (root === null) return false;
  if (!(await flushPendingSaves())) return false;
  try {
    const snapshot = await api.deleteNode(root, id);
    if (store().openId === id) store().setOpen(null);
    store().applySnapshot(snapshot);
    notify(`${id} をゴミ箱に移しました`);
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

export async function revealInFinder(nodeId: string | null): Promise<void> {
  try {
    await api.revealInFinder(nodeId);
  } catch (error) {
    reportError(error);
  }
}
