/**
 * モックの変更系操作（docs/architecture.md 3.4 を簡略に再現）。すべて新しい配列・オブジェクトを返す。
 */
import type {
  BackendError,
  BackendErrorCode,
  CreateNodeInput,
  JsonValue,
  NodeMeta,
  NodeMetaPatch,
  NodeSections,
  SectionKey,
} from "../lib/types";
import { ROOT_CONFIG_SKELETON, trimBlankLines, type MockNode } from "./fixtures";
import { MiniYamlError, parseMiniYaml } from "./miniYaml";
import { gateOf, hasResults, nowRfc3339, predictionStateOf } from "./mockReconcile";

export function fail(code: BackendErrorCode, message: string): never {
  const error: BackendError = { code, message };
  throw error;
}

export function findNode(nodes: readonly MockNode[], id: string): MockNode {
  const node = nodes.find((n) => n.meta.id === id);
  if (!node) fail("not_found", `ノード ${id} が見つかりません。`);
  return node;
}

export function replaceNode(nodes: readonly MockNode[], next: MockNode): MockNode[] {
  return nodes.map((n) => (n.meta.id === next.meta.id ? next : n));
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

function validateTitle(title: string): string {
  const t = title.trim();
  if (t.length < 1 || t.length > 120 || /[\r\n]/.test(t)) {
    fail("invalid_input", "タイトルは 1〜120 文字の 1 行で書いてください。");
  }
  return t;
}

export function parseConfig(raw: string | null): { config: JsonValue | null; error: string | null } {
  if (raw === null) return { config: null, error: null };
  try {
    return { config: parseMiniYaml(raw), error: null };
  } catch (e) {
    const message = e instanceof MiniYamlError ? e.message : String(e);
    return { config: null, error: `config.yaml を YAML として読めません（${message}）` };
  }
}

function nextId(nodes: readonly MockNode[]): string {
  const max = nodes.reduce((m, n) => Math.max(m, Number.parseInt(n.dirName.slice(0, 4), 10) || 0), 0);
  return String(max + 1).padStart(4, "0");
}

function applyParentSkip(nodes: MockNode[], input: CreateNodeInput, now: string): MockNode[] {
  if (input.parentId === null) return nodes;
  const parent = findNode(nodes, input.parentId);
  if (parent.meta.type === "question") {
    fail("invalid_input", "疑問ノードの下には子ノードを作れません。先に「実験にする」で実験ノードにしてください。");
  }
  if (gateOf(parent) !== "required") return nodes;
  if (!input.parentSkip) {
    fail("gate_required", `${parent.meta.id} の「予測とのズレ」と「考察」がまだです。書くか、理由を書いてスキップしてください。`);
  }
  if (input.parentSkip.reason.trim() === "") fail("invalid_input", "スキップの理由を書いてください。");
  const skip = {
    reason: input.parentSkip.reason.trim(),
    triggerType: input.parentSkip.triggerType,
    createdAt: now,
    resolvedAt: null,
  };
  return replaceNode(nodes, { ...parent, meta: { ...parent.meta, skip } });
}

export function createNodeOp(nodes: readonly MockNode[], input: CreateNodeInput): { nodes: MockNode[]; id: string } {
  const title = validateTitle(input.title);
  if (!SLUG_RE.test(input.slug)) {
    fail("invalid_input", "スラッグは英小文字・数字・ハイフンで、先頭は英数字にしてください（40 文字まで）。");
  }
  if (input.rationale.trim() === "") fail("invalid_input", "次の判断（なぜこのノードを作るか）を書いてください。");
  const now = nowRfc3339();
  const withSkip = applyParentSkip(nodes.slice(), input, now);
  const parent = input.parentId === null ? null : findNode(withSkip, input.parentId);
  const id = nextId(withSkip);
  const isExperiment = input.nodeType === "experiment";
  const configRaw = !isExperiment ? null : parent ? parent.configRaw : ROOT_CONFIG_SKELETON;
  const meta: NodeMeta = {
    id,
    title,
    parent: input.parentId,
    status: "draft",
    type: input.nodeType,
    createdAt: now,
    rationale: input.rationale.trim(),
    diffOverrideReason: null,
    predictionLockedAt: null,
    predictionHash: null,
    predictionLate: false,
    skip: null,
  };
  const node: MockNode = {
    dirName: `${id}-${input.slug}`,
    meta,
    sections: { question: "", prediction: "", gap: "", discussion: "" },
    configRaw,
    summary: null,
    runs: [],
    figures: [],
  };
  return { nodes: [...withSkip, node], id };
}

export function saveSectionOp(node: MockNode, section: SectionKey, content: string): MockNode {
  if (section === "prediction") {
    const state = predictionStateOf(node);
    if (state === "locked" || state === "tampered") {
      fail("prediction_locked", "結果が入ったあとなので予測はロックされています。予測とのズレに書いてください。");
    }
  }
  const sections: NodeSections = { ...node.sections, [section]: trimBlankLines(content) };
  return { ...node, sections };
}

function cleanOptional(value: string): string | null {
  const t = value.trim();
  return t === "" ? null : t;
}

export function updateMetaOp(nodes: readonly MockNode[], node: MockNode, patch: NodeMetaPatch): MockNode {
  let meta: NodeMeta = { ...node.meta };
  let configRaw = node.configRaw;
  if (patch.title !== undefined) meta = { ...meta, title: validateTitle(patch.title) };
  if (patch.rationale !== undefined) meta = { ...meta, rationale: cleanOptional(patch.rationale) };
  if (patch.diffOverrideReason !== undefined) {
    meta = { ...meta, diffOverrideReason: cleanOptional(patch.diffOverrideReason) };
  }
  if (patch.status !== undefined) {
    if (hasResults(node)) fail("invalid_input", "結果が入ったあとのステータスはアプリが決めます。");
    meta = { ...meta, status: patch.status };
  }
  if (patch.nodeType !== undefined) {
    if (hasResults(node)) fail("invalid_input", "結果が入ったノードの種別は変えられません。");
    if (patch.nodeType === "question" && nodes.some((n) => n.meta.parent === node.meta.id)) {
      fail("invalid_input", "子ノードを持つノードは疑問にできません。");
    }
    if (patch.nodeType === "experiment" && configRaw === null) {
      const parent = nodes.find((n) => n.meta.id === node.meta.parent);
      configRaw = parent?.configRaw ?? ROOT_CONFIG_SKELETON;
    }
    meta = { ...meta, type: patch.nodeType };
  }
  return { ...node, meta, configRaw };
}

export function saveConfigOp(node: MockNode, content: string): MockNode {
  if (node.meta.type !== "experiment") fail("invalid_input", "疑問ノードには config.yaml を置けません。");
  const { config, error } = parseConfig(content);
  if (error) fail("parse", `${error}。保存していません。`);
  if (config !== null && (typeof config !== "object" || Array.isArray(config))) {
    fail("parse", "config.yaml のいちばん外側は「キー: 値」の並びにしてください。保存していません。");
  }
  return { ...node, configRaw: content };
}
