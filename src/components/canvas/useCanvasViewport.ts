/**
 * キャンバスのビューポートの決め方（docs/architecture.md 6.4）。
 * - カードを開いていない最初の表示：全体が収まる倍率（最大等倍）で左上から
 * - 拡大縮小と移動の範囲は木の大きさで決める（viewLimits）。範囲が変わって外に出たら、いちばん近い中の位置へ戻す
 * - カードを開いたら：開いた大きさが測れてから、そのカードが画面に収まるよう**等倍**で寄せる
 * - フォーカスしたカードが画面の外なら、いまの倍率のまま見える位置まで寄せる
 * 動きは transform（ビューポートの移動）だけ。prefers-reduced-motion では動かさずに移す。
 */
import { useReactFlow } from "@xyflow/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import type { CardSize, TreePosition } from "../../lib/tree";
import type { MeasuredSize } from "./cardSizeStore";
import { VIEW_MARGIN, contentBounds, type ViewSize } from "./canvasModel";
import { MIN_ZOOM_FLOOR, clampViewport, viewLimits, type ViewLimits, type Viewport } from "./viewLimits";

const MOVE_MS = 260;

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const duration = () => (reducedMotion() ? 0 : MOVE_MS);

interface ViewportInput {
  root: string | null;
  openId: string | null;
  layout: ReadonlyMap<string, TreePosition>;
  sizeOf: (id: string) => CardSize;
  sizes: Readonly<Record<string, MeasuredSize>>;
  allMeasured: boolean;
  view: ViewSize;
  /** 表示上の親（開いたカードの左に親が見えるよう寄せるため）。 */
  parentOf: (id: string) => string | null;
  containerRef: RefObject<HTMLElement | null>;
  /** 人がドラッグ・ホイールで動かしている最中か（そのあいだは範囲へ戻す動きを入れない）。 */
  userMoving: RefObject<boolean>;
}

function limitsOf(input: Pick<ViewportInput, "layout" | "sizeOf" | "view">): ViewLimits {
  return viewLimits(contentBounds(input.layout, input.sizeOf), input.view);
}

/**
 * 開いたカードの画面上の左端。親が丸ごと見える余地があれば親を左端に、
 * 無ければカードを右に寄せて親をできるだけ見せる。親が無ければ中央。
 */
export function openCardLeft(
  pos: TreePosition,
  size: CardSize,
  view: ViewSize,
  parentId: string | null,
  layout: ReadonlyMap<string, TreePosition>,
): number {
  const parent = parentId === null ? undefined : layout.get(parentId);
  if (!parent) return Math.max(VIEW_MARGIN, (view.width - size.width) / 2);
  const withParent = VIEW_MARGIN + (pos.x - parent.x);
  if (withParent + size.width <= view.width - VIEW_MARGIN) return withParent;
  return Math.max(VIEW_MARGIN, view.width - VIEW_MARGIN - size.width);
}

/** 開いたカードの画面上の上端。カードは丸ごと見せたまま、親の上端をできるだけ見せる。 */
export function openCardTop(pos: TreePosition, size: CardSize, view: ViewSize, parent: TreePosition | undefined): number {
  if (!parent) return VIEW_MARGIN;
  const withParent = VIEW_MARGIN + (pos.y - parent.y);
  return Math.max(VIEW_MARGIN, Math.min(withParent, view.height - VIEW_MARGIN - size.height));
}

export interface CanvasViewport {
  /** カードが画面の外なら、いまの倍率のまま見える位置まで寄せる。 */
  ensureVisible: (id: string) => void;
  /** いまの木と画面での拡大縮小・移動の範囲（React Flow に渡す）。 */
  limits: ViewLimits;
}

/** 開いたカードが画面（余白の内側ではなく、画面そのもの）からはみ出しているか。 */
export function overflowsView(
  pos: TreePosition,
  size: CardSize,
  viewport: { x: number; y: number; zoom: number },
  view: ViewSize,
): boolean {
  const left = pos.x * viewport.zoom + viewport.x;
  const top = pos.y * viewport.zoom + viewport.y;
  const right = left + size.width * viewport.zoom;
  const bottom = top + size.height * viewport.zoom;
  return left < -0.5 || top < -0.5 || right > view.width + 0.5 || bottom > view.height + 0.5;
}

export function useCanvasViewport(input: ViewportInput): CanvasViewport {
  const flow = useReactFlow();
  const framedRoot = useRef<string | null>(null);
  const pendingOpen = useRef<string | null>(null);
  /** 寄せる動きの最中（途中のビューポートを「はみ出し」と見なして寄せ直さない）。 */
  const movingUntil = useRef(0);
  const latest = useRef(input);
  useLayoutEffect(() => {
    latest.current = input;
  });
  /** 範囲の内側に収めてから移す（範囲の外の位置に置くと、次に触ったときに飛ぶため）。 */
  const moveTo = useCallback(
    (vp: Viewport, ms: number) => {
      const target = clampViewport(vp, limitsOf(latest.current), latest.current.view);
      movingUntil.current = performance.now() + ms + 50;
      void flow.setViewport(target, { duration: ms });
    },
    [flow],
  );

  const frameCard = useCallback(
    (id: string, animate: boolean) => {
      const { layout, sizeOf, view, parentOf } = latest.current;
      const pos = layout.get(id);
      if (!pos) return;
      const size = sizeOf(id);
      const parentId = parentOf(id);
      const left = openCardLeft(pos, size, view, parentId, layout);
      const top = openCardTop(pos, size, view, parentId === null ? undefined : layout.get(parentId));
      moveTo({ x: left - pos.x, y: top - pos.y, zoom: 1 }, animate ? duration() : 0);
    },
    [moveTo],
  );

  const fitAll = useCallback(() => {
    const { layout, sizeOf, view } = latest.current;
    const b = contentBounds(layout, sizeOf);
    if (b === null || view.width === 0) return;
    const fit = Math.min((view.width - VIEW_MARGIN * 2) / b.width, (view.height - VIEW_MARGIN * 2) / b.height);
    const zoom = Math.max(MIN_ZOOM_FLOOR, Math.min(1, fit));
    moveTo({ x: VIEW_MARGIN * 2 - b.minX * zoom, y: VIEW_MARGIN - b.minY * zoom, zoom }, 0);
  }, [moveTo]);

  // 最初の表示（プロジェクトごとに 1 回。全カードの大きさが測れてから）
  useEffect(() => {
    if (!input.allMeasured || input.root === null || framedRoot.current === input.root || input.view.width === 0) return;
    framedRoot.current = input.root;
    if (input.openId) frameCard(input.openId, false);
    else fitAll();
  }, [input.allMeasured, input.root, input.openId, input.view.width, frameCard, fitAll]);

  // 開いたら、開いた大きさが測れて並べ直したあとで寄せる
  useEffect(() => {
    pendingOpen.current = input.openId;
  }, [input.openId]);
  useEffect(() => {
    const id = pendingOpen.current;
    if (id === null || framedRoot.current !== input.root) return;
    if (!input.sizes[id]?.open) return;
    pendingOpen.current = null;
    frameCard(id, true);
  }, [input.sizes, input.layout, input.root, frameCard]);

  // 開いている間に、ウィンドウやカードの大きさが変わって画面からはみ出したら寄せ直す（はみ出したときだけ）。
  // 寄せる動きの最中に変わった分は、動き終わってから確かめ直す（取りこぼさない）
  const recheck = useRef<number | null>(null);
  const refitIfOverflowing = useCallback(() => {
    const { openId, sizes, layout, view, root } = latest.current;
    if (openId === null || pendingOpen.current !== null || framedRoot.current !== root) return;
    const wait = movingUntil.current - performance.now();
    if (wait > 0) {
      if (recheck.current !== null) window.clearTimeout(recheck.current);
      recheck.current = window.setTimeout(() => {
        recheck.current = null;
        refitIfOverflowing();
      }, wait + 10);
      return;
    }
    const measured = sizes[openId];
    const pos = layout.get(openId);
    if (!measured?.open || !pos || view.width === 0) return;
    if (overflowsView(pos, measured, flow.getViewport(), view)) frameCard(openId, true);
  }, [flow, frameCard]);
  useEffect(() => {
    refitIfOverflowing();
  }, [input.openId, input.sizes, input.layout, input.view, input.root, refitIfOverflowing]);
  useEffect(
    () => () => {
      if (recheck.current !== null) window.clearTimeout(recheck.current);
    },
    [],
  );

  /** フォーカスしたカードが画面の外なら、いまの倍率のまま寄せる（DOM の実際の位置で判断する）。 */
  const ensureVisible = useCallback(
    (id: string) => {
      const container = latest.current.containerRef.current;
      const el = document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`);
      if (!container || !el) return;
      const c = container.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const dx = r.left < c.left + VIEW_MARGIN ? c.left + VIEW_MARGIN - r.left : r.right > c.right - VIEW_MARGIN ? c.right - VIEW_MARGIN - r.right : 0;
      const dy = r.top < c.top + VIEW_MARGIN ? c.top + VIEW_MARGIN - r.top : r.bottom > c.bottom - VIEW_MARGIN ? c.bottom - VIEW_MARGIN - r.bottom : 0;
      if (dx === 0 && dy === 0) return;
      const vp = flow.getViewport();
      moveTo({ x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom }, duration());
    },
    [flow, moveTo],
  );

  // 範囲が変わったら（カードを閉じて木が縮んだ、画面が狭くなった など）、外に出ていれば中へ戻す。
  // 人が動かしている最中と、こちらで寄せている最中は触らない（寄せる先はすでに範囲の中）
  const { layout, sizeOf, view, allMeasured, root, userMoving } = input;
  const limits = useMemo(() => limitsOf({ layout, sizeOf, view }), [layout, sizeOf, view]);
  useEffect(() => {
    if (!allMeasured || root === null || framedRoot.current !== root || userMoving.current) return;
    if (performance.now() < movingUntil.current) return;
    const vp = flow.getViewport();
    const next = clampViewport(vp, limits, view);
    if (next !== vp) void flow.setViewport(next, { duration: duration() });
  }, [flow, limits, view, allMeasured, root, userMoving]);

  return { ensureVisible, limits };
}
