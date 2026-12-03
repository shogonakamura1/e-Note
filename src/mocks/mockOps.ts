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
import { gateCarrier, gateOf, hasResults, nowRfc3339, predictionStateOf } from "./mockReconcile";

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

/** experiment を作るとき：ゲートを持つノード（3.3）の gate を見て、required なら parentSkip をそこへ書く。 */
function applyGateSkip(nodes: MockNode[], input: CreateNodeInput, now: string): MockNode[] {
  const carrier = gateCarrier(nodes, input.parentId);
  if (carrier === null || gateOf(carrier) !== "required") return nodes;
  if (!input.parentSkip) {
    fail("gate_required", `${carrier.meta.id} の「予測とのズレ」と「考察」がまだです。書くか、理由を書いてスキップしてください。`);
  }
  if (input.parentSkip.reason.trim() === "") fail("invalid_input", "スキップの理由を書いてください。");
  const skip = {
    reason: input.parentSkip.reason.trim(),
    triggerType: input.parentSkip.triggerType,
    createdAt: now,
    resolvedAt: null,
  };
  return replaceNode(nodes, { ...carrier, meta: { ...carrier.meta, skip } });
}

/** 親子の組み合わせ：experiment の親は experiment / issue / なし。issue の親は experiment / なし。 */
function checkParent(nodes: readonly MockNode[], input: CreateNodeInput): MockNode | null {
  if (input.parentId === null) return null;
  const parent = findNode(nodes, input.parentId);
  if (input.nodeType === "issue" && parent.meta.type === "issue") {
    fail("invalid_input", "issue の下に issue は書けません。この issue から実験を作るか、親の実験に issue を書いてください。");
  }
  return parent;
}

/** 新しい出発点（親のない実験）の config のコピー元。Rust の config_source_for_root と同じ規則。 */
function configSourceForRoot(nodes: readonly MockNode[], input: CreateNodeInput): MockNode | null {
  if (input.configFrom === null) return null;
  if (input.nodeType === "issue") fail("invalid_input", "issue には config.yaml がありません。");
  if (input.parentId !== null) fail("invalid_input", "親のある実験は、親の config.yaml をコピーします。");
  const source = findNode(nodes, input.configFrom);
  if (source.meta.type === "issue") fail("invalid_input", "issue は config.yaml のコピー元にできません。");
  return source;
}

function newMeta(id: string, title: string, input: CreateNodeInput, parent: MockNode | null, now: string): NodeMeta {
  const isIssue = input.nodeType === "issue";
  return {
    id,
    title,
    parent: input.parentId,
    status: isIssue ? "open" : "draft",
    type: input.nodeType,
    createdAt: now,
    rationale: cleanOptional(input.rationale),
    diffOverrideReason: null,
    predictionLockedAt: null,
    predictionHash: null,
    predictionLate: false,
    skip: null,
    closes: !isIssue && parent?.meta.type === "issue" ? input.closes : false,
    closedAt: null,
    closedBy: null,
    closeReason: null,
  };
}

export function createNodeOp(nodes: readonly MockNode[], input: CreateNodeInput): { nodes: MockNode[]; id: string } {
  const title = validateTitle(input.title);
  if (!SLUG_RE.test(input.slug)) {
    fail("invalid_input", "スラッグは英小文字・数字・ハイフンで、先頭は英数字にしてください（40 文字まで）。");
  }
  const isIssue = input.nodeType === "issue";
  if (!isIssue && input.rationale.trim() === "") fail("invalid_input", "次の判断（なぜこのノードを作るか）を書いてください。");
  checkParent(nodes, input);
  const rootSource = configSourceForRoot(nodes, input);
  const now = nowRfc3339();
  // issue を書くときはゲートをかけない
  const withSkip = isIssue ? nodes.slice() : applyGateSkip(nodes.slice(), input, now);
  const parent = input.parentId === null ? null : findNode(withSkip, input.parentId);
  const id = nextId(withSkip);
  // config はいちばん近い祖先の実験（issue を飛ばす）からコピー。新しい出発点は選んだ実験から。無ければ雛形
  const source = isIssue ? null : (rootSource ?? gateCarrier(withSkip, input.parentId));
  const configRaw = isIssue ? null : source ? source.configRaw : ROOT_CONFIG_SKELETON;
  const node: MockNode = {
    dirName: `${id}-${input.slug}`,
    meta: newMeta(id, title, input, parent, now),
    sections: { question: isIssue ? trimBlankLines(input.body) : "", prediction: "", gap: "", discussion: "" },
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

function patchIssueState(node: MockNode, meta: NodeMeta, patch: NodeMetaPatch): NodeMeta {
  if (patch.issueState === undefined) return meta;
  if (node.meta.type !== "issue") fail("invalid_input", "閉じる・開き直すのは issue だけです。");
  if (patch.issueState.status === "open") {
    return { ...meta, status: "open", closedAt: null, closedBy: null, closeReason: null };
  }
  return { ...meta, status: "closed", closedAt: nowRfc3339(), closedBy: null, closeReason: patch.issueState.reason };
}

export function updateMetaOp(nodes: readonly MockNode[], node: MockNode, patch: NodeMetaPatch): MockNode {
  let meta: NodeMeta = { ...node.meta };
  if (patch.title !== undefined) meta = { ...meta, title: validateTitle(patch.title) };
  if (patch.rationale !== undefined) meta = { ...meta, rationale: cleanOptional(patch.rationale) };
  if (patch.diffOverrideReason !== undefined) {
    meta = { ...meta, diffOverrideReason: cleanOptional(patch.diffOverrideReason) };
  }
  if (patch.status !== undefined) {
    if (node.meta.type !== "experiment") fail("invalid_input", "issue のステータスは「閉じる」「開き直す」で変えてください。");
    if (hasResults(node)) fail("invalid_input", "結果が入ったあとのステータスはアプリが決めます。");
    meta = { ...meta, status: patch.status };
  }
  if (patch.closes !== undefined) {
    const parent = nodes.find((n) => n.meta.id === node.meta.parent);
    if (node.meta.type !== "experiment") fail("invalid_input", "closes は実験にだけ付けられます。");
    if (patch.closes && parent?.meta.type !== "issue") fail("invalid_input", "親が issue でない実験は issue を閉じられません。");
    meta = { ...meta, closes: patch.closes };
  }
  return { ...node, meta: patchIssueState(node, meta, patch) };
}

export function saveConfigOp(node: MockNode, content: string): MockNode {
  if (node.meta.type !== "experiment") fail("invalid_input", "issue には config.yaml を置けません。");
  const { config, error } = parseConfig(content);
  if (error) fail("parse", `${error}。保存していません。`);
  if (config !== null && (typeof config !== "object" || Array.isArray(config))) {
    fail("parse", "config.yaml のいちばん外側は「キー: 値」の並びにしてください。保存していません。");
  }
  return { ...node, configRaw: content };
}
