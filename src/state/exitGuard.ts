/**
 * 終了時の保存待ち。赤ボタン・⌘W・⌘Q で呼ばれ、保留中の保存を済ませてから終了する。
 * 保存できない欄（衝突中・明示保存の編集中・保存の失敗）が残っていれば、モーダルで選ばせる：
 * 「戻って確認する」（終了しない）／「保存せずに終了」。
 *
 * 加えて、ウィンドウのフォーカスが外れたときにも黙って保存を試す（Dock からの終了など、
 * この経路を通らない終了への保険）。
 */
import { create } from "zustand";
import { api } from "../lib/api";
import { collectUnsaved, flushPendingSaves, type UnsavedItem } from "./pendingSaves";
import { reportError } from "./toastStore";

interface ExitState {
  /** 確認中のとき、残っている欄。 */
  unsaved: readonly UnsavedItem[] | null;
  resolve: ((quit: boolean) => void) | null;
}

export const useExitStore = create<ExitState>(() => ({ unsaved: null, resolve: null }));

/** モーダルの選択。true なら終了する。 */
export function answerExit(quit: boolean): void {
  const { resolve } = useExitStore.getState();
  useExitStore.setState({ unsaved: null, resolve: null });
  resolve?.(quit);
}

/** 終了してよいか。全部保存できたら true。残りがあれば人に聞く。 */
export async function handleExitRequest(): Promise<boolean> {
  const unsaved = await collectUnsaved();
  if (unsaved.length === 0) return true;
  // 確認中にもう一度終了操作が来たら、前の問いは「終了しない」で閉じて聞き直す
  answerExit(false);
  return new Promise<boolean>((resolve) => {
    useExitStore.setState({ unsaved, resolve });
  });
}

let installed = false;

/** 起動時に 1 回だけ呼ぶ。 */
export async function installExitGuard(): Promise<void> {
  if (installed) return;
  installed = true;
  window.addEventListener("blur", () => {
    void flushPendingSaves({ notify: false });
  });
  try {
    await api.onExitRequested(handleExitRequest);
  } catch (error) {
    reportError(error);
  }
}
