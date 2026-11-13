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

export function hasResults(node: MockNode): boolean {
  return node.runs.some((r) => r.metrics !== null || r.error !== null);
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
  if (node.meta.type === "question") return "clear";
  if (reviewedBoth(node.sections)) return "clear";
  if (hasActiveSkipMeta(node.meta) && node.meta.skip?.triggerType === "presentation") {
    return "deferred";
  }
  return "required";
}
