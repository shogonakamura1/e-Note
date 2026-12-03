/**
 * キャンバスの拡大縮小と移動の範囲（docs/architecture.md 6.4）。木の大きさと画面の大きさから決める。
 * - 縮小：木の全体が画面の約半分に見える倍率まで（大きいプロジェクトほど小さくできる）。等倍より下は要らない木なら等倍まで
 * - 拡大：1.2 倍まで
 * - 移動：木の外側は、上下左右とも「画面の半分」と「木の半分」の小さいほうまで。
 *   等倍なら大きな木の端を画面の真ん中まで動かせ、いちばん縮めたときは木が画面の真ん中に来る
 */
import type { CardSize, TreePosition } from "../../lib/tree";
import type { ViewSize } from "./canvasModel";

export const MAX_ZOOM = 1.2;
/** 木の全体がこの割合に見える倍率までは縮められる。 */
export const MIN_FILL = 0.5;
/** 木がとても大きくても、これより小さくはしない（カードが点になるだけなので）。 */
export const MIN_ZOOM_FLOOR = 0.05;
/** 大きさがまだ測れていないときの縮小の下限。 */
export const FALLBACK_MIN_ZOOM = 0.4;

export interface TreeRect {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export type Extent = [[number, number], [number, number]];

export interface ViewLimits {
  minZoom: number;
  maxZoom: number;
  translateExtent: Extent;
}

const INFINITE_EXTENT: Extent = [
  [-Infinity, -Infinity],
  [Infinity, Infinity],
];

/** 並べたカード全体を囲む矩形。カードが無ければ null。 */
export function treeBounds(layout: ReadonlyMap<string, TreePosition>, sizeOf: (id: string) => CardSize): TreeRect | null {
  if (layout.size === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [id, p] of layout) {
    const s = sizeOf(id);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + s.width);
    maxY = Math.max(maxY, p.y + s.height);
  }
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}

export function viewLimits(bounds: TreeRect | null, view: ViewSize): ViewLimits {
  if (bounds === null || bounds.width <= 0 || bounds.height <= 0 || view.width <= 0 || view.height <= 0) {
    return { minZoom: FALLBACK_MIN_ZOOM, maxZoom: MAX_ZOOM, translateExtent: INFINITE_EXTENT };
  }
  const fit = Math.min(view.width / bounds.width, view.height / bounds.height);
  const minZoom = Math.min(1, Math.max(MIN_ZOOM_FLOOR, fit * MIN_FILL));
  const padX = Math.min(view.width, bounds.width) / 2;
  const padY = Math.min(view.height, bounds.height) / 2;
  return {
    minZoom,
    maxZoom: MAX_ZOOM,
    translateExtent: [
      [bounds.minX - padX, bounds.minY - padY],
      [bounds.minX + bounds.width + padX, bounds.minY + bounds.height + padY],
    ],
  };
}

/** 1 軸ぶんの寄せ量（d3-zoom の constrain と同じ：範囲が画面より狭ければ真ん中、広ければはみ出た分だけ戻す）。 */
function shift(lowGap: number, highGap: number): number {
  if (highGap > lowGap) return (lowGap + highGap) / 2;
  return Math.min(0, lowGap) || Math.max(0, highGap);
}

/** 範囲の外にいるビューポートを、いちばん近い範囲の中の位置へ戻す。中にいればそのまま返す。 */
export function clampViewport(vp: Viewport, limits: ViewLimits, view: ViewSize): Viewport {
  const zoom = Math.min(limits.maxZoom, Math.max(limits.minZoom, vp.zoom));
  let { x, y } = vp;
  if (zoom !== vp.zoom) {
    // 画面の真ん中に見えている点を動かさずに倍率を変える
    const cx = (view.width / 2 - vp.x) / vp.zoom;
    const cy = (view.height / 2 - vp.y) / vp.zoom;
    x = view.width / 2 - cx * zoom;
    y = view.height / 2 - cy * zoom;
  }
  const [[ex0, ey0], [ex1, ey1]] = limits.translateExtent;
  const dx = shift(-x / zoom - ex0, (view.width - x) / zoom - ex1);
  const dy = shift(-y / zoom - ey0, (view.height - y) / zoom - ey1);
  // 1 px に満たない寄せは誤差として扱う（同じビューポートを返して、移す動きを起こさない）
  if (zoom === vp.zoom && Math.abs(dx * zoom) < 0.5 && Math.abs(dy * zoom) < 0.5) return vp;
  return { x: x + dx * zoom, y: y + dy * zoom, zoom };
}
