import { create } from "zustand";
import { errorMessage } from "../lib/types";

export type ToastKind = "info" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastState {
  toasts: readonly Toast[];
  push: (kind: ToastKind, message: string) => number;
  dismiss: (id: number) => void;
}

const MAX_TOASTS = 4;
let nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (kind, message) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, kind, message }].slice(-MAX_TOASTS) }));
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function notify(message: string): void {
  useToastStore.getState().push("info", message);
}

/** コマンドの失敗を画面下に出す。握りつぶさない。 */
export function reportError(error: unknown): void {
  useToastStore.getState().push("error", errorMessage(error));
}

/** 保存できずに残った欄を知らせる（先へ進まなかった理由）。 */
export function notifyUnsaved(messages: readonly string[]): void {
  const body = messages.join("／");
  useToastStore.getState().push("error", `保存されていない入力があるので、先へ進みませんでした。${body}`);
}
