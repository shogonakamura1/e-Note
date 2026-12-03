/**
 * ブラウザ（`npm run dev`）で画面を確認するための開発用モック。本番ビルドには含まれない。
 * 仕様は docs/architecture.md「7. 開発用モック」。
 *
 * URL のクエリで初期状態を変えられる（見た目の確認用）:
 *   ?mock=welcome  最近開いた一覧を空にする（開始画面から始まる）
 *   ?mock=fresh    ノード 0 件のプロジェクトを開く
 */
import type { Backend } from "../lib/api";
import type {
  ConfigTemplate,
  ExperimentsMdState,
  ProjectIssue,
  ProjectSettings,
  ProjectSnapshot,
  RecentProject,
} from "../lib/types";
import { DEFAULT_TEMPLATE, SAMPLE_NAME, SAMPLE_ROOT, loadSampleNodes, loadSampleTemplate, type MockNode } from "./fixtures";
import {
  createNodeOp,
  deleteNodeOp,
  fail,
  findNode,
  parseConfig,
  replaceNode,
  saveConfigOp,
  saveRunNotesOp,
  saveSectionOp,
  saveSummaryOp,
  updateMetaOp,
} from "./mockOps";
import { applyCloses, gateOf, hasResults, isExperiment, nowRfc3339, predictionStateOf, reconcileNode } from "./mockReconcile";
import { installMockControls } from "./mockControls";
import { createMockClaude } from "./mockClaude";

export interface MockProject {
  root: string;
  name: string;
  template: ConfigTemplate;
  templateExists: boolean;
  nodes: MockNode[];
  issues: ProjectIssue[];
  experimentsMd: ExperimentsMdState;
}

export interface MockStore {
  project: MockProject | null;
  recent: RecentProject[];
  exports: Array<{ name: string; content: string }>;
  /** 画面が登録した「終了してよいか」の確認。⌘Q や赤ボタンを模すときに呼ぶ。 */
  exitHandler: (() => Promise<boolean>) | null;
  /** true のあいだ、書き込み系がすべて失敗する（保存失敗の画面を確かめる用）。 */
  failWrites: boolean;
  /** 実験コードのフォルダ（アプリの設定。プロジェクトの root ごと）。 */
  codeDirs: Map<string, string>;
}

const LATENCY_MS = 40;
export const FRESH_ROOT = "/Users/demo/research/new-study";
const MISSING_ROOT = "/Users/demo/research/rag-chunking-2025";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 本物と同じく、新しいスナップショットほど大きい通し番号を振る。 */
let lastRevision = Date.now();
const nextRevision = (): number => {
  lastRevision += 1;
  return lastRevision;
};

function mockMode(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("mock");
}

function initialRecent(): RecentProject[] {
  if (mockMode() === "welcome") return [];
  const sample = { path: SAMPLE_ROOT, name: SAMPLE_NAME, openedAt: "2026-11-12T18:20:00+09:00", exists: true };
  const fresh = { path: FRESH_ROOT, name: "new-study", openedAt: "2026-11-01T09:00:00+09:00", exists: true };
  const missing = { path: MISSING_ROOT, name: "rag-chunking-2025", openedAt: "2026-10-02T15:00:00+09:00", exists: false };
  return mockMode() === "fresh" ? [fresh, sample, missing] : [sample, fresh, missing];
}

export function loadProject(path: string): MockProject {
  if (path === SAMPLE_ROOT) {
    return {
      root: SAMPLE_ROOT,
      name: SAMPLE_NAME,
      template: loadSampleTemplate(),
      templateExists: true,
      nodes: reconcileAll(loadSampleNodes()),
      issues: [],
      experimentsMd: "missing",
    };
  }
  const name = path.split("/").filter(Boolean).pop() ?? path;
  return { root: path, name, template: DEFAULT_TEMPLATE, templateExists: false, nodes: [], issues: [], experimentsMd: "missing" };
}

/** 規則 1〜5（各実験）のあとに規則 6（Closes。reviewed に変わった実験が親の issue を閉じる）。 */
export function reconcileAll(nodes: readonly MockNode[]): MockNode[] {
  const now = nowRfc3339();
  return applyCloses(nodes, nodes.map((n) => reconcileNode(n, now)), now);
}

export function toSnapshot(project: MockProject): ProjectSnapshot {
  const nodes = [...project.nodes]
    .sort((a, b) => a.meta.id.localeCompare(b.meta.id))
    .map((n) => {
      const { config, error } = parseConfig(n.configRaw);
      return {
        id: n.meta.id,
        dirName: n.dirName,
        meta: n.meta,
        sections: n.sections,
        configRaw: n.configRaw,
        config,
        configError: error,
        summary: n.summary,
        runNotes: isExperiment(n) ? n.runNotes : null,
        // runs/ を読むのは実験だけ（issue・出発点に置かれた結果は読まない）
        runs: isExperiment(n) ? n.runs : [],
        figures: n.figures,
        hasResults: hasResults(n),
        predictionState: predictionStateOf(n),
        gate: gateOf(n),
      };
    });
  return structuredClone({
    revision: nextRevision(),
    root: project.root,
    name: project.name,
    template: project.template,
    templateExists: project.templateExists,
    nodes,
    issues: project.issues,
    experimentsMd: project.experimentsMd,
  });
}

function requireProject(store: MockStore): MockProject {
  if (!store.project) fail("no_project", "プロジェクトが開かれていません。フォルダを開いてください。");
  return store.project;
}

/** 書き込みの宛先が、いま開いているプロジェクトか確かめる（本物の `project_changed` と同じ）。 */
function requireTarget(store: MockStore, root: string): void {
  if (store.failWrites) fail("io", "ファイルに書き込めませんでした（モックで失敗させています）。");
  if (requireProject(store).root !== root) {
    fail("project_changed", "別のプロジェクトに切り替わったため保存しませんでした");
  }
}

function touchRecent(recent: readonly RecentProject[], project: MockProject): RecentProject[] {
  const entry = { path: project.root, name: project.name, openedAt: nowRfc3339(), exists: true };
  return [entry, ...recent.filter((r) => r.path !== project.root)].slice(0, 10);
}

export function createMockBackend(): Backend {
  const store: MockStore = {
    project: null,
    recent: initialRecent(),
    exports: [],
    exitHandler: null,
    failWrites: false,
    codeDirs: new Map(),
  };
  const settingsOf = (root: string): ProjectSettings => ({ codeDir: store.codeDirs.get(root) ?? null });
  const handlers = new Set<(snapshot: ProjectSnapshot) => void>();

  const emit = () => {
    if (!store.project) return;
    const snapshot = toSnapshot(store.project);
    handlers.forEach((h) => h(snapshot));
  };

  /** 変更 → reconcile → スナップショット。 */
  const commit = (update: (project: MockProject) => MockProject): ProjectSnapshot => {
    const next = update(requireProject(store));
    store.project = { ...next, nodes: reconcileAll(next.nodes) };
    return toSnapshot(store.project);
  };

  const updateNode = (nodeId: string, f: (node: MockNode, all: MockNode[]) => MockNode) =>
    commit((p) => ({ ...p, nodes: replaceNode(p.nodes, f(findNode(p.nodes, nodeId), p.nodes)) }));

  const claude = createMockClaude({ project: () => store.project });
  installMockControls(store, { emit, commit, initialRecent, loadProject, setClaudeAvailable: claude.setAvailable });

  return {
    async pickProjectFolder() {
      await delay(LATENCY_MS);
      return mockMode() === "fresh" ? FRESH_ROOT : SAMPLE_ROOT;
    },
    async openProject(path) {
      await delay(LATENCY_MS);
      if (path === MISSING_ROOT) fail("not_found", `フォルダが見つかりません: ${path}`);
      store.project = loadProject(path);
      store.recent = touchRecent(store.recent, store.project);
      return toSnapshot(store.project);
    },
    async getSnapshot() {
      await delay(LATENCY_MS);
      return store.project ? toSnapshot(store.project) : null;
    },
    async closeProject() {
      await delay(LATENCY_MS);
      store.project = null;
    },
    async listRecentProjects() {
      await delay(LATENCY_MS);
      return structuredClone(store.recent);
    },
    async forgetRecentProject(path) {
      await delay(LATENCY_MS);
      store.recent = store.recent.filter((r) => r.path !== path);
      return structuredClone(store.recent);
    },
    async createNode(root, input) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      let id = "";
      const snapshot = commit((p) => {
        const result = createNodeOp(p.nodes, input);
        id = result.id;
        return { ...p, nodes: result.nodes, templateExists: true };
      });
      return { snapshot, nodeId: id };
    },
    async saveSection(root, nodeId, section, content) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      return updateNode(nodeId, (n) => saveSectionOp(n, section, content));
    },
    async updateNodeMeta(root, nodeId, patch) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      return updateNode(nodeId, (n, all) => updateMetaOp(all, n, patch));
    },
    async saveConfig(root, nodeId, content) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      return updateNode(nodeId, (n) => saveConfigOp(n, content));
    },
    async deleteNode(root, nodeId) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      return commit((p) => ({ ...p, nodes: deleteNodeOp(p.nodes, nodeId) }));
    },
    async saveSummary(root, nodeId, content) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      return updateNode(nodeId, (n) => saveSummaryOp(n, content));
    },
    async saveRunNotes(root, nodeId, content) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      return updateNode(nodeId, (n) => saveRunNotesOp(n, content));
    },
    async getProjectSettings(root) {
      await delay(LATENCY_MS);
      return settingsOf(root);
    },
    async pickCodeDir(root) {
      await delay(LATENCY_MS);
      // フォルダを選ぶダイアログの代わり：プロジェクトの隣の決まったフォルダを選んだことにする
      store.codeDirs.set(root, `${root}-code`);
      return settingsOf(root);
    },
    async clearCodeDir(root) {
      await delay(LATENCY_MS);
      store.codeDirs.delete(root);
      return { codeDir: null };
    },
    async generateExperimentsMd(root, overwrite) {
      await delay(LATENCY_MS);
      requireTarget(store, root);
      const project = requireProject(store);
      if (project.experimentsMd === "outdated" && !overwrite) {
        fail("already_exists", "EXPERIMENTS.md は内容の違うファイルがすでにあります。上書きするか確認してください。");
      }
      return commit((p) => ({ ...p, experimentsMd: "current" }));
    },
    async exportMarkdown(suggestedName, content) {
      await delay(LATENCY_MS);
      const project = requireProject(store);
      store.exports = [...store.exports, { name: suggestedName, content }];
      return `${project.root}/${suggestedName}`;
    },
    async readFigure(nodeId, fileName) {
      await delay(LATENCY_MS);
      const node = findNode(requireProject(store).nodes, nodeId);
      if (!node.figures.includes(fileName)) fail("not_found", `図 ${fileName} が見つかりません。`);
      return mockFigureDataUrl(fileName);
    },
    async revealInFinder() {
      await delay(LATENCY_MS);
    },
    async onProjectChanged(handler) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    async onExitRequested(handler) {
      store.exitHandler = handler;
      return () => {
        if (store.exitHandler === handler) store.exitHandler = null;
      };
    },
    claudeStatus: () => claude.claudeStatus(),
    claudeStart: (root, request) => claude.claudeStart(root, request),
    claudeCancel: (runId) => claude.claudeCancel(runId),
    onClaudeEvent: (handler) => claude.onClaudeEvent(handler),
  };
}

/** モックの図。外部に取りに行かないよう、その場で SVG を作る。 */
function mockFigureDataUrl(fileName: string): string {
  const bars = [0.57, 0.59, 0.66, 0.7]
    .map((v, i) => `<rect x="${40 + i * 70}" y="${220 - v * 260}" width="40" height="${v * 260}" fill="#3f6fd8"/>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240" viewBox="0 0 360 240"><rect width="360" height="240" fill="#fff"/><line x1="30" y1="220" x2="340" y2="220" stroke="#333"/>${bars}<text x="30" y="20" font-family="monospace" font-size="12">${fileName}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
