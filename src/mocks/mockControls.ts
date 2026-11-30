/**
 * `window.__enoteMock`：外部（Claude Code やエディタ）の変更を模す操作。E2E と見た目確認用。
 * 変更はファイル監視と同じく少し遅れて `onProjectChanged` で届く。
 */
import type { ProjectIssue, ProjectSnapshot, RecentProject, SectionKey } from "../lib/types";
import { SAMPLE_ROOT, trimBlankLines, type MockNode } from "./fixtures";
import { findNode, replaceNode } from "./mockOps";
import type { MockProject, MockStore } from "./mockBackend";

export interface MockControls {
  /** 結果の到着（runs/<runName>/metrics.json が置かれた）。 */
  addRun(nodeId: string, runName?: string, metrics?: Record<string, number>): Promise<void>;
  /** 外部エディタで node.md のセクションを書き換えた。 */
  editSection(nodeId: string, section: SectionKey, content: string): Promise<void>;
  addFigure(nodeId: string, fileName?: string): Promise<void>;
  addIssue(issue?: Partial<ProjectIssue>): Promise<void>;
  /** 初期状態に戻す。開いていればサンプルを開き直して通知する。 */
  reset(): Promise<void>;
  /** exportMarkdown で書き出した内容。 */
  exports(): Array<{ name: string; content: string }>;
  /** 赤ボタン・⌘W・⌘Q を模す。登録された終了ハンドラを呼び、終了してよいか（true）を返す。 */
  requestExit(): Promise<boolean>;
  /** 外部ツールが node.md を壊した（frontmatter が読めない）：ノードがスナップショットから消える。 */
  breakNode(nodeId: string): Promise<void>;
  /** 壊れた node.md が直った：ノードが戻る。 */
  repairNode(nodeId: string): Promise<void>;
  /** 外部で frontmatter の parent を書き換えた。 */
  setParent(nodeId: string, parent: string | null): Promise<void>;
  /** on のあいだ、保存などの書き込みをすべて失敗させる。 */
  failWrites(on: boolean): void;
  /** いま「ファイル」に保存されているセクションの中身（E2E で保存の有無を確かめる）。 */
  savedSection(nodeId: string, section: SectionKey): string | null;
  /** claude CLI が見つからない状態を模す。 */
  setClaudeAvailable(available: boolean): void;
}

declare global {
  interface Window {
    __enoteMock?: MockControls;
  }
}

interface ControlDeps {
  emit: () => void;
  commit: (update: (project: MockProject) => MockProject) => ProjectSnapshot;
  initialRecent: () => RecentProject[];
  loadProject: (path: string) => MockProject;
  setClaudeAvailable: (available: boolean) => void;
}

/** ファイル監視のまとめ時間（300ms）に近い遅れ。 */
const WATCH_DELAY_MS = 120;

export function installMockControls(store: MockStore, deps: ControlDeps): void {
  if (typeof window === "undefined") return;

  const external = (update: (project: MockProject) => MockProject) =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        if (store.project) {
          deps.commit(update);
          deps.emit();
        }
        resolve();
      }, WATCH_DELAY_MS);
    });

  const updateNode = (nodeId: string, f: (node: MockNode) => MockNode) =>
    external((p) => ({ ...p, nodes: replaceNode(p.nodes, f(findNode(p.nodes, nodeId))) }));

  const broken = new Map<string, MockNode>();

  window.__enoteMock = {
    breakNode(nodeId) {
      return external((p) => {
        const node = findNode(p.nodes, nodeId);
        broken.set(nodeId, node);
        const issue: ProjectIssue = {
          severity: "error",
          nodeId: null,
          path: `nodes/${node.dirName}/node.md`,
          message: "frontmatter が読めないので読み込んでいません。",
        };
        return { ...p, nodes: p.nodes.filter((n) => n.meta.id !== nodeId), issues: [...p.issues, issue] };
      });
    },
    repairNode(nodeId) {
      return external((p) => {
        const node = broken.get(nodeId);
        if (!node) return p;
        broken.delete(nodeId);
        const path = `nodes/${node.dirName}/node.md`;
        return { ...p, nodes: [...p.nodes, node], issues: p.issues.filter((i) => i.path !== path) };
      });
    },
    setParent(nodeId, parent) {
      return updateNode(nodeId, (n) => ({ ...n, meta: { ...n.meta, parent } }));
    },
    addRun(nodeId, runName, metrics) {
      return updateNode(nodeId, (n) => {
        const name = runName ?? `seed${n.runs.length}`;
        const run = { name, metrics: metrics ?? { exact_match: 0.61, avg_tokens: 92 }, error: null, hasOutputs: false };
        return { ...n, runs: [...n.runs.filter((r) => r.name !== name), run] };
      });
    },
    editSection(nodeId, section, content) {
      return updateNode(nodeId, (n) => ({ ...n, sections: { ...n.sections, [section]: trimBlankLines(content) } }));
    },
    addFigure(nodeId, fileName = "exact_match_by_seed.png") {
      return updateNode(nodeId, (n) => ({ ...n, figures: [...n.figures.filter((f) => f !== fileName), fileName] }));
    },
    addIssue(issue) {
      const full: ProjectIssue = {
        severity: issue?.severity ?? "warning",
        nodeId: issue?.nodeId ?? null,
        path: issue?.path ?? "nodes/0005-Temp",
        message: issue?.message ?? "フォルダ名が規約（4 桁の番号-英小文字のスラッグ）に合っていないので読み込んでいません。",
      };
      return external((p) => ({ ...p, issues: [...p.issues, full] }));
    },
    async reset() {
      store.recent = deps.initialRecent();
      store.exports = [];
      if (store.project) {
        store.project = deps.loadProject(store.project.root || SAMPLE_ROOT);
        deps.emit();
      }
    },
    exports() {
      return structuredClone(store.exports);
    },
    failWrites(on) {
      store.failWrites = on;
    },
    async requestExit() {
      return store.exitHandler ? store.exitHandler() : true;
    },
    savedSection(nodeId, section) {
      return store.project?.nodes.find((n) => n.meta.id === nodeId)?.sections[section] ?? null;
    },
    setClaudeAvailable(available) {
      deps.setClaudeAvailable(available);
    },
  };
}
