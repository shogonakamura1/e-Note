/**
 * 入力欄の「保留中の保存」の登録簿。
 * ノードの切り替え・プロジェクトの切り替え・ゲートの判定・書き出し・終了の前に、ここで保存を待ち合わせる
 * （docs/architecture.md 6.7）。保存できなかった欄が 1 つでもあれば先へ進まない。
 */
import { notifyUnsaved } from "./toastStore";

/** 保存できずに残っている欄。 */
export interface UnsavedItem {
  /** 欄の名前（例: 考察、config.yaml）。 */
  label: string;
  /** 何が残っているかを言う文。 */
  message: string;
}

/** 保存し終えた（または保存するものが無い）なら null、残っていればその説明。 */
export type Flusher = () => Promise<UnsavedItem | null>;

const flushers = new Set<Flusher>();

export function registerFlusher(flusher: Flusher): () => void {
  flushers.add(flusher);
  return () => {
    flushers.delete(flusher);
  };
}

/** 保留中の保存をすべて試み、保存できずに残った欄を返す。 */
export async function collectUnsaved(): Promise<UnsavedItem[]> {
  const results = await Promise.all([...flushers].map((f) => f()));
  return results.filter((r): r is UnsavedItem => r !== null);
}

export interface FlushOptions {
  /** 残った欄をトーストで知らせる（既定 true）。ウィンドウのフォーカスが外れたときなどは黙って試す。 */
  notify?: boolean;
}

/** すべて保存できたら true。残りがあれば（既定では知らせて）false。呼ぶ側は false なら先へ進まない。 */
export async function flushPendingSaves(options: FlushOptions = {}): Promise<boolean> {
  const unsaved = await collectUnsaved();
  if (unsaved.length > 0 && (options.notify ?? true)) notifyUnsaved(unsaved.map((u) => u.message));
  return unsaved.length === 0;
}
