/**
 * 空の欄で＋を押して出した文章のブロック（アプリを開いているあいだだけ覚える）。
 * 中身を書けば、そのあとは中身があるので覚えていなくても出る。ゲートの「考察を書く」なども、ここで欄を出してからフォーカスする。
 */
import { create } from "zustand";

interface RevealState {
  keys: Record<string, true>;
}

export const useRevealStore = create<RevealState>(() => ({ keys: {} }));

const keyOf = (root: string, nodeId: string, row: string) => `${root}\n${nodeId}\n${row}`;

export function revealRow(root: string, nodeId: string, row: string): void {
  useRevealStore.setState((s) => ({ keys: { ...s.keys, [keyOf(root, nodeId, row)]: true } }));
}

/** ＋で出した空のブロックを外す（中身を消したあと、＋に戻す）。 */
export function hideRevealed(root: string, nodeId: string, row: string): void {
  useRevealStore.setState((s) => {
    const keys = { ...s.keys };
    delete keys[keyOf(root, nodeId, row)];
    return { keys };
  });
}

export function useRevealed(root: string, nodeId: string, row: string): boolean {
  return useRevealStore((s) => s.keys[keyOf(root, nodeId, row)] === true);
}

/** 欄を出して、描かれてから入力欄にフォーカスする。 */
export function revealAndFocus(root: string, nodeId: string, row: string, fieldId: string): void {
  revealRow(root, nodeId, row);
  window.setTimeout(() => document.getElementById(fieldId)?.focus({ preventScroll: false }), 30);
}
