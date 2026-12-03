/**
 * モックの変更系操作（docs/architecture.md 3.4 を簡略に再現）。すべて新しい配列・オブジェクトを返す。
 */
import type {
  CreateNodeInput,
  JsonValue,
  NodeLayout,
  NodeMeta,
  NodeMetaPatch,
  NodeSections,
  NodeStatus,
  SectionKey,
} from "../lib/types";
import { NEW_NODE_KINDS } from "../lib/types";
import { ROOT_CONFIG_SKELETON, trimBlankLines, type MockNode } from "./fixtures";
import { MiniYamlError, parseMiniYaml } from "./miniYaml";
import { fail } from "./mockError";
import { customLabels, defaultLayout, headingLines, isRowKey, relayoutExtra, validateLayout } from "./mockLayout";
import { configHolder, gateCarrier, gateOf, hasResults, nowRfc3339, predictionStateOf } from "./mockReconcile";

export { fail };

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

/**
 * 親子の組み合わせ：experiment の親は experiment / issue / 出発点 / なし。issue の親は experiment / なし。
 * 出発点は親を持てない（ルートだけ）。
 */
function checkParent(nodes: readonly MockNode[], input: CreateNodeInput): MockNode | null {
  if (input.parentId === null) return null;
  if (input.nodeType === "start") fail("invalid_input", "出発点は親を持てません。新しい木の最初に作ってください。");
  const parent = findNode(nodes, input.parentId);
  if (input.nodeType === "issue" && parent.meta.type === "issue") {
    fail("invalid_input", "issue の下に issue は書けません。この issue から実験を作るか、親の実験に issue を書いてください。");
  }
  if (input.nodeType === "issue" && parent.meta.type === "start") {
    fail("invalid_input", "出発点の下には実験だけを作れます。issue は実験の下に書いてください。");
  }
  return parent;
}

/** 種別ごとの必須項目：実験は次の判断、出発点はなぜここから始めるか。 */
function checkRequiredText(input: CreateNodeInput): void {
  if (input.nodeType === "experiment" && input.rationale.trim() === "") {
    fail("invalid_input", "次の判断（なぜこのノードを作るか）を書いてください。");
  }
  if (input.nodeType === "start" && input.body.trim() === "") {
    fail("invalid_input", "なぜここから始めるかを書いてください。");
  }
}

/**
 * 出発点（と、後方互換の親のない実験）の config のコピー元。Rust の config_source_for_root と同じ規則。
 * コピー元は experiment か出発点。issue は invalid_input、無い id は not_found。
 */
function configSourceForRoot(nodes: readonly MockNode[], input: CreateNodeInput): MockNode | null {
  if (input.configFrom === null) return null;
  if (input.nodeType === "issue") fail("invalid_input", "issue には config.yaml がありません。");
  if (input.parentId !== null) fail("invalid_input", "親のある実験は、親の config.yaml をコピーします。");
  const source = findNode(nodes, input.configFrom);
  if (source.meta.type === "issue") fail("invalid_input", "issue は config.yaml のコピー元にできません。");
  return source;
}

const INITIAL_STATUS: Readonly<Record<CreateNodeInput["nodeType"], NodeStatus>> = {
  experiment: "draft",
  issue: "open",
  start: "start",
};

/**
 * 新しい実験の欄の並び：比較相手（issue を飛ばして、いちばん近い実験か出発点）が実験なら、その rows / hidden / kinds を写す。
 * 引き継ぐ相手が無い実験（出発点の下・親のない実験）は既定の並びで、種類は NEW_NODE_KINDS（条件・結果とも none）。
 * issue と出発点は既定（欄を使わない）。
 */
function newLayout(nodes: readonly MockNode[], input: CreateNodeInput): NodeLayout {
  if (input.nodeType !== "experiment") return defaultLayout();
  const source = input.parentId === null ? null : configHolder(nodes, input.parentId);
  // 引き継ぐ相手が無い実験は、条件と結果の欄を空（none）にして＋から選んでもらう
  if (source === null || source.meta.type !== "experiment") return { ...defaultLayout(), kinds: { ...NEW_NODE_KINDS } };
  const { rows, hidden, kinds } = source.meta;
  return { rows: [...rows], hidden: [...hidden], kinds: { ...kinds } };
}

function newMeta(id: string, title: string, input: CreateNodeInput, parent: MockNode | null, now: string): NodeMeta {
  const isExperiment = input.nodeType === "experiment";
  return {
    id,
    title,
    parent: input.parentId,
    status: INITIAL_STATUS[input.nodeType],
    type: input.nodeType,
    createdAt: now,
    // 出発点は判断理由を書かない（なぜここから始めるかは本文の「問い」）
    rationale: input.nodeType === "start" ? null : cleanOptional(input.rationale),
    diffOverrideReason: null,
    predictionLockedAt: null,
    predictionHash: null,
    predictionLate: false,
    skip: null,
    closes: isExperiment && parent?.meta.type === "issue" ? input.closes : false,
    closedAt: null,
    closedBy: null,
    closeReason: null,
    ...defaultLayout(),
  };
}

/**
 * 新しいノードの config.yaml。issue は持たない。出発点・親のない実験は選んだコピー元か雛形。
 * 親のある実験はいちばん近い祖先の実験か出発点（issue を飛ばす）から。無ければ雛形。
 */
function newConfigRaw(nodes: readonly MockNode[], input: CreateNodeInput, rootSource: MockNode | null): string | null {
  if (input.nodeType === "issue") return null;
  const source = rootSource ?? configHolder(nodes, input.parentId);
  return source ? source.configRaw : ROOT_CONFIG_SKELETON;
}

export function createNodeOp(nodes: readonly MockNode[], input: CreateNodeInput): { nodes: MockNode[]; id: string } {
  const title = validateTitle(input.title);
  if (!SLUG_RE.test(input.slug)) {
    fail("invalid_input", "スラッグは英小文字・数字・ハイフンで、先頭は英数字にしてください（40 文字まで）。");
  }
  checkRequiredText(input);
  checkParent(nodes, input);
  const rootSource = configSourceForRoot(nodes, input);
  const now = nowRfc3339();
  // ゲートは実験を作るときだけ（issue・出発点は parentSkip を無視する）
  const withSkip = input.nodeType === "experiment" ? applyGateSkip(nodes.slice(), input, now) : nodes.slice();
  const parent = input.parentId === null ? null : findNode(withSkip, input.parentId);
  const id = nextId(withSkip);
  // issue の内容・出発点のなぜここから始めるかは「## 問い」に書く
  const question = input.nodeType === "experiment" ? "" : trimBlankLines(input.body);
  // 足した欄は見出しのラベルだけ写す（中身は空）
  const layout = newLayout(withSkip, input);
  const extra = customLabels(layout.rows).map((label) => ({ label, content: "" }));
  const node: MockNode = {
    dirName: `${id}-${input.slug}`,
    meta: { ...newMeta(id, title, input, parent, now), ...layout },
    sections: { question, prediction: "", gap: "", discussion: "", conditions: "", extra },
    configRaw: newConfigRaw(withSkip, input, rootSource),
    summary: null,
    runNotes: null,
    runs: [],
    figures: [],
  };
  return { nodes: [...withSkip, node], id };
}

const SECTION_LABELS: Readonly<Record<SectionKey, string>> = {
  question: "問い",
  prediction: "予測",
  gap: "予測とのズレ",
  discussion: "考察",
  conditions: "条件",
};

const BODY_KEYS: ReadonlySet<string> = new Set<SectionKey>(["question", "prediction", "gap", "discussion", "conditions"]);

function isSectionKey(section: string): section is SectionKey {
  return BODY_KEYS.has(section);
}

/**
 * ノードを消して、子を消したノードの親につなぎ直す（Rust の delete_node と同じ規則）。
 * issue が issue・出発点の下に入るなら何もせず invalid_input。issue から外れた実験の closes は false にする。
 */
export function deleteNodeOp(nodes: readonly MockNode[], id: string): MockNode[] {
  const target = findNode(nodes, id);
  const newParentId = target.meta.parent;
  const newParent = newParentId === null ? null : (nodes.find((n) => n.meta.id === newParentId) ?? null);
  const children = nodes.filter((n) => n.meta.parent === id);
  for (const child of children) {
    if (child.meta.type === "issue" && (newParent?.meta.type === "issue" || newParent?.meta.type === "start")) {
      const place = newParent.meta.type === "issue" ? "issue" : "出発点";
      fail("invalid_input", `${id} を消すと、issue ${child.meta.id} が${place}の下に入るので消せません。`);
    }
  }
  return nodes
    .filter((n) => n.meta.id !== id)
    .map((n) => {
      if (n.meta.parent !== id) return n;
      const closes = n.meta.closes && newParent?.meta.type === "issue";
      return { ...n, meta: { ...n.meta, parent: newParentId, closes } };
    });
}

/** section が保存先として使えるか（本物の save_section と同じ）。issue と出発点は「問い」だけ。 */
function checkSectionTarget(node: MockNode, section: string): void {
  const name = isSectionKey(section) ? SECTION_LABELS[section] : section;
  if (node.meta.type === "issue" && section !== "question") {
    fail("invalid_input", `issue ノードには「${name}」はありません。内容は「問い」に書いてください。`);
  }
  if (node.meta.type === "start" && section !== "question") {
    fail("invalid_input", `出発点には「${name}」はありません。なぜここから始めるかは「問い」に書いてください。`);
  }
  // experiment：本文の決まった欄か、rows にある足した欄（判断・結果は本文の欄ではない）
  const isCustom = !isRowKey(section) && node.meta.rows.includes(section);
  if (!isSectionKey(section) && !isCustom) fail("invalid_input", `「${section}」という欄はありません。`);
}

/** 本文に、そのノードで見出しとして読む行と同じ行は書けない（書くと欄の境目が変わってしまう）。 */
function checkForbiddenHeading(node: MockNode, content: string): void {
  const headings = new Set(headingLines(node.meta.type, node.meta.rows));
  const line = content.replace(/\r\n?/g, "\n").split("\n").find((l) => headings.has(l.trimEnd()));
  if (line !== undefined) {
    fail("invalid_input", `本文に見出しと同じ行「${line.trimEnd()}」は書けません。別の書き方にしてください。`);
  }
}

function withSectionText(sections: NodeSections, section: string, text: string): NodeSections {
  if (isSectionKey(section)) return { ...sections, [section]: text };
  const extra = sections.extra.some((item) => item.label === section)
    ? sections.extra.map((item) => (item.label === section ? { label: item.label, content: text } : item))
    : [...sections.extra, { label: section, content: text }];
  return { ...sections, extra };
}

/** section：決まった欄のキー（question / prediction / gap / discussion / conditions）か、rows にある足した欄のラベル。 */
export function saveSectionOp(node: MockNode, section: SectionKey | (string & {}), content: string): MockNode {
  checkSectionTarget(node, section);
  if (section === "prediction") {
    const state = predictionStateOf(node);
    if (state === "locked" || state === "tampered") {
      fail("prediction_locked", "結果が入ったあとなので予測はロックされています。予測とのズレに書いてください。");
    }
  }
  checkForbiddenHeading(node, content);
  return { ...node, sections: withSectionText(node.sections, section, trimBlankLines(content)) };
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

/** 出発点で変えられるのはタイトルだけ。 */
function checkStartPatch(node: MockNode, patch: NodeMetaPatch): void {
  if (node.meta.type !== "start") return;
  const others = [patch.rationale, patch.diffOverrideReason, patch.status, patch.closes, patch.issueState, patch.layout];
  if (others.some((value) => value !== undefined)) {
    fail("invalid_input", `${node.meta.id} は出発点です。変えられるのはタイトルだけです。`);
  }
}

export function updateMetaOp(nodes: readonly MockNode[], node: MockNode, patch: NodeMetaPatch): MockNode {
  checkStartPatch(node, patch);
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
  return patchLayout({ ...node, meta: patchIssueState(node, meta, patch) }, patch);
}

/** 欄の並び・消した欄・種類をまとめて置き換える（experiment だけ）。並びから外した空の足した欄は見出しごと消える。 */
function patchLayout(node: MockNode, patch: NodeMetaPatch): MockNode {
  if (patch.layout === undefined) return node;
  if (node.meta.type !== "experiment") fail("invalid_input", "欄の並びを変えられるのは実験だけです。");
  const layout = validateLayout(patch.layout);
  return { ...node, meta: { ...node.meta, ...layout }, sections: relayoutExtra(node.sections, layout.rows) };
}

export function saveConfigOp(node: MockNode, content: string): MockNode {
  // 出発点は条件（出発時の config.yaml）を持つので保存できる
  if (node.meta.type === "issue") fail("invalid_input", "issue には config.yaml を置けません。");
  const { config, error } = parseConfig(content);
  if (error) fail("parse", `${error}。保存していません。`);
  if (config !== null && (typeof config !== "object" || Array.isArray(config))) {
    fail("parse", "config.yaml のいちばん外側は「キー: 値」の並びにしてください。保存していません。");
  }
  return { ...node, configRaw: content };
}

/** 結果のサマリ（summary.md）は実験だけ。issue と出発点は invalid_input（本物の save_summary と同じ）。 */
export function saveSummaryOp(node: MockNode, content: string): MockNode {
  if (node.meta.type === "issue") {
    fail("invalid_input", "issue ノードには結果のサマリはありません。issue から作った実験に書いてください。");
  }
  if (node.meta.type === "start") {
    fail("invalid_input", "出発点には結果のサマリはありません。出発点から作った実験に書いてください。");
  }
  return { ...node, summary: content };
}

/** 実行の記録（run-notes.md）は実験だけ。結果が入ったかどうかには関係しない。 */
export function saveRunNotesOp(node: MockNode, content: string): MockNode {
  if (node.meta.type === "issue") fail("invalid_input", "issue ノードには実行の記録はありません。issue から作った実験に書いてください。");
  if (node.meta.type === "start") fail("invalid_input", "出発点には実行の記録はありません。出発点から作った実験に書いてください。");
  return { ...node, runNotes: content };
}
