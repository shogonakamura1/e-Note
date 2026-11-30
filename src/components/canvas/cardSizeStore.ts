/**
 * カードの実際の大きさ（レイアウト上の px。ズームの影響を受けない offsetWidth / offsetHeight）。
 * 各カードが ResizeObserver で報告し、キャンバスはこの大きさで並べ直す（docs/architecture.md 6.4）。
 * プロジェクトごとに持つ（別のプロジェクトの同じ id の大きさを持ち越さない）。
 */
import { create } from "zustand";

export interface MeasuredSize {
  width: number;
  height: number;
  /** 開いた状態で測った大きさか（開いた直後の寄せは、開いた大きさが測れてから行う）。 */
  open: boolean;
}

interface CardSizeState {
  /** sizes がどのプロジェクトのものか。 */
  root: string | null;
  sizes: Readonly<Record<string, MeasuredSize>>;
  report: (root: string, id: string, size: MeasuredSize) => void;
  /** いないカードの大きさを捨てる。 */
  retain: (ids: ReadonlySet<string>) => void;
}

const EMPTY: Readonly<Record<string, MeasuredSize>> = {};

export const useCardSizeStore = create<CardSizeState>((set) => ({
  root: null,
  sizes: EMPTY,
  report: (root, id, size) =>
    set((s) => {
      if (s.root !== root) return { root, sizes: { [id]: size } };
      const prev = s.sizes[id];
      if (prev && prev.width === size.width && prev.height === size.height && prev.open === size.open) return s;
      return { sizes: { ...s.sizes, [id]: size } };
    }),
  retain: (ids) =>
    set((s) => {
      const kept = Object.entries(s.sizes).filter(([id]) => ids.has(id));
      return kept.length === Object.keys(s.sizes).length ? s : { sizes: Object.fromEntries(kept) };
    }),
}));

/** いま開いているプロジェクトの大きさ。別のプロジェクトのものなら空。 */
export function useCardSizes(root: string | null): Readonly<Record<string, MeasuredSize>> {
  return useCardSizeStore((s) => (root !== null && s.root === root ? s.sizes : EMPTY));
}
