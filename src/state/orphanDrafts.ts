/**
 * 保存できなかった入力の退避所。欄がアンマウントされるとき（開いていたノードが外部の変更で一時的に読めなくなった、
 * ロックに間に合わなかった等）に、最後の保存に失敗した下書きを捨てずにここへ置く。
 *
 * - そのノードのカードを開くと、元の欄のそばに「保存できなかった入力」として出る（薄く・選択してコピーできる・閉じられる）
 * - ノードが戻ってこなくても、上部バーの「保存できなかった入力」から本文を取り出せる
 * - メモリにだけ持つ。アプリを閉じたら消える（終了の確認で、残っていることを伝える）
 */
import { create } from "zustand";

export interface OrphanTarget {
  root: string;
  nodeId: string;
  /** 欄を見分ける名前（DOM の id。例: field-gap、config.yaml）。 */
  field: string;
}

export interface OrphanDraft extends OrphanTarget {
  key: string;
  /** 欄の名前（例: 予測とのズレ）。 */
  label: string;
  text: string;
  /** 退避した日時（ローカル時刻の ISO 文字列）。 */
  savedAt: string;
}

export interface StashInput extends OrphanTarget {
  label: string;
  text: string;
}

interface OrphanDraftState {
  drafts: readonly OrphanDraft[];
  stash: (input: StashInput) => void;
  dismiss: (key: string) => void;
}

let counter = 0;

function localIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export const useOrphanDraftStore = create<OrphanDraftState>((set) => ({
  drafts: [],
  stash: (input) => {
    if (input.text.trim() === "") return;
    counter += 1;
    const draft: OrphanDraft = { ...input, key: `${Date.now()}-${counter}`, savedAt: localIso(new Date()) };
    set((s) => ({ drafts: [...s.drafts, draft] }));
  },
  dismiss: (key) => set((s) => ({ drafts: s.drafts.filter((d) => d.key !== key) })),
}));

export function draftsFor(
  drafts: readonly OrphanDraft[],
  root: string,
  nodeId: string,
  field: string,
): OrphanDraft[] {
  return drafts.filter((d) => d.root === root && d.nodeId === nodeId && d.field === field);
}
