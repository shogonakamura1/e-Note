/**
 * docs/architecture.md 3.3 の reconcile をモック用に簡略に再現する。
 * 本物は Rust（sha256）。ここでは同じ規則を FNV-1a のハッシュで回す。
 */
import type { GateState, NodeMeta, NodeSections, PredictionState } from "../lib/types";
import type { MockNode } from "./fixtures";

function normalizeForHash(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim();
}

export function mockHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of normalizeForHash(text)) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `mock-fnv1a-${h.toString(16).padStart(8, "0")}`;
}

export const EMPTY_HASH = mockHash("");

export function isBlank(text: string): boolean {
  return text.trim() === "";
}

/** 実験だけが結果・予測ロック・ステータスの自動判定・ゲートを持つ。issue と出発点（start）は持たない。 */
export function isExperiment(node: MockNode): boolean {
  return node.meta.type === "experiment";
}

/**
 * 実験の結果：runs/ の数値か、summary.md の文章（中身があるとき）。issue と出発点の runs/ は読まない（本物は警告を出す）。
 */
export function hasResults(node: MockNode): boolean {
  if (!isExperiment(node)) return false;
  return node.runs.some((r) => r.metrics !== null || r.error !== null) || (node.summary ?? "").trim() !== "";
}

export function hasActiveSkipMeta(meta: NodeMeta): boolean {
  return meta.skip !== null && meta.skip.resolvedAt === null;
}

function reviewedBoth(sections: NodeSections): boolean {
  return !isBlank(sections.gap) && !isBlank(sections.discussion);
}

/** 秒精度・ローカルオフセットの RFC 3339。 */
export function nowRfc3339(date: Date = new Date()): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
  );
}

function lockStep(meta: NodeMeta, node: MockNode, now: string): NodeMeta {
  let next = meta;
  if (hasResults(node) && next.predictionLockedAt === null) {
    next = { ...next, predictionLockedAt: now, predictionHash: mockHash(node.sections.prediction) };
  }
  if (next.predictionLockedAt !== null && next.predictionHash === null) {
    next = { ...next, predictionHash: mockHash(node.sections.prediction) };
  }
  if (next.predictionLockedAt !== null && next.predictionHash === EMPTY_HASH) {
    const late = !isBlank(node.sections.prediction);
    if (next.predictionLate !== late) next = { ...next, predictionLate: late };
  }
  return next;
}

/** 3.3 の 4：有効な skip があり、ズレと考察が両方書かれたら解消する。 */
function resolveSkipStep(meta: NodeMeta, node: MockNode, now: string): NodeMeta {
  if (!hasActiveSkipMeta(meta) || !meta.skip || !reviewedBoth(node.sections)) return meta;
  return { ...meta, skip: { ...meta.skip, resolvedAt: now } };
}

/** 3.3 の 5：結果が入ったあとのステータスは書かれた内容から一意に決める。 */
function statusStep(meta: NodeMeta, node: MockNode): NodeMeta {
  if (!hasResults(node)) return meta;
  const status = reviewedBoth(node.sections) ? "reviewed" : hasActiveSkipMeta(meta) ? "skipped" : "done";
  return status === meta.status ? meta : { ...meta, status };
}

export function reconcileNode(node: MockNode, now: string = nowRfc3339()): MockNode {
  // 規則 1〜5 は experiment だけ（issue・出発点の status はそのまま）
  if (!isExperiment(node)) return node;
  const meta = statusStep(resolveSkipStep(lockStep(node.meta, node, now), node, now), node);
  return meta === node.meta ? node : { ...node, meta };
}

export function predictionStateOf(node: MockNode): PredictionState {
  const { predictionLockedAt, predictionHash } = node.meta;
  if (predictionLockedAt === null) return "open";
  if (predictionHash === EMPTY_HASH) {
    return isBlank(node.sections.prediction) ? "missing" : "late";
  }
  return predictionHash === mockHash(node.sections.prediction) ? "locked" : "tampered";
}

export function gateOf(node: MockNode): GateState {
  if (!isExperiment(node)) return "clear";
  if (reviewedBoth(node.sections)) return "clear";
  if (hasActiveSkipMeta(node.meta) && node.meta.skip?.triggerType === "presentation") {
    return "deferred";
  }
  return "required";
}

/**
 * 3.3 の規則 6（Closes）：experiment の status が reviewed **に変わったとき**、closes が true で親が open の issue なら閉じる。
 * 「変わったとき」だけ（出来事）なので、変わる前（before）と後（after）を比べる。開き直した issue は閉じ直さない。
 */
export function applyCloses(before: readonly MockNode[], after: readonly MockNode[], now: string): MockNode[] {
  const prevStatus = new Map(before.map((n) => [n.meta.id, n.meta.status]));
  const closing = new Map<string, string>();
  for (const n of after) {
    const becameReviewed = n.meta.type === "experiment" && n.meta.status === "reviewed" && prevStatus.get(n.meta.id) !== "reviewed";
    if (becameReviewed && n.meta.closes && n.meta.parent !== null && !closing.has(n.meta.parent)) {
      closing.set(n.meta.parent, n.meta.id);
    }
  }
  if (closing.size === 0) return after.slice();
  return after.map((n) => {
    const by = closing.get(n.meta.id);
    if (by === undefined || n.meta.type !== "issue" || n.meta.status !== "open") return n;
    return { ...n, meta: { ...n.meta, status: "closed", closedAt: now, closedBy: by, closeReason: "completed" } };
  });
}

/**
 * parentId 自身から祖先へたどり、issue を飛ばして、最初に `accept` を満たすノード。
 * 出発点（start）は木の始まりなので、そこで止まる。循環していても止まる。
 */
function walkFrom(
  nodes: readonly MockNode[],
  parentId: string | null,
  accept: (node: MockNode) => boolean,
): MockNode | null {
  const byId = new Map(nodes.map((n) => [n.meta.id, n]));
  let current = parentId;
  let guard = 0;
  while (current !== null && guard <= nodes.length) {
    const node = byId.get(current);
    if (!node) return null;
    if (accept(node)) return node;
    if (node.meta.type === "start") return null;
    current = node.meta.parent;
    guard += 1;
  }
  return null;
}

/**
 * 新しい実験を作るときに考察を確かめる相手：作る実験の親が experiment ならその親、issue ならいちばん近い祖先の experiment。
 * 出発点で止まる（出発点の下の最初の実験にはゲートが無い）。
 */
export function gateCarrier(nodes: readonly MockNode[], parentId: string | null): MockNode | null {
  return walkFrom(nodes, parentId, isExperiment);
}

/** 新しい実験の config.yaml のコピー元：issue を飛ばして、いちばん近い experiment か出発点。 */
export function configHolder(nodes: readonly MockNode[], parentId: string | null): MockNode | null {
  return walkFrom(nodes, parentId, (node) => node.meta.type !== "issue");
}
