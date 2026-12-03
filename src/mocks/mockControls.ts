/**
 * `window.__enoteMock`：外部（Claude Code やエディタ）の変更を模す操作。E2E と見た目確認用。
 * 変更はファイル監視と同じく少し遅れて `onProjectChanged` で届く。
 */
import type { NodeSections, ProjectIssue, ProjectSnapshot, RecentProject, SectionKey } from "../lib/types";
import { SAMPLE_ROOT, trimBlankLines, type MockNode } from "./fixtures";
import { findNode, replaceNode } from "./mockOps";
import type { MockProject, MockStore } from "./mockBackend";

export interface MockControls {
  /** 結果の到着（runs/<runName>/metrics.json が置かれた）。 */
  addRun(nodeId: string, runName?: string, metrics?: Record<string, number>): Promise<void>;
  /** 外部エディタで node.md のセクションを書き換えた。section は決まった欄のキーか、足した欄のラベル。 */
  editSection(nodeId: string, section: SectionKey | (string & {}), content: string): Promise<void>;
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
  /** いま「ファイル」に保存されているセクションの中身（E2E で保存の有無を確かめる）。足した欄はラベルで。 */
  savedSection(nodeId: string, section: SectionKey | (string & {})): string | null;
  /** 実験コードのフォルダ（アプリの設定）を、開いているプロジェクト（無ければサンプル）について決める。null で外す。 */
  setCodeDir(path: string | null): void;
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

const BODY_KEYS: readonly string[] = ["question", "prediction", "gap", "discussion", "conditions"];

/** 決まった欄はそのキー、それ以外は足した欄のラベルとして中身を読む。 */
function sectionText(sections: NodeSections, section: string): string | null {
  if (BODY_KEYS.includes(section)) return sections[section as SectionKey];
  return sections.extra.find((item) => item.label === section)?.content ?? null;
}

/** 外部の書き換え：足した欄は、その見出しが並びにあるものだけ中身を変える（無ければ何もしない）。 */
function withSection(sections: NodeSections, section: string, text: string): NodeSections {
  if (BODY_KEYS.includes(section)) return { ...sections, [section]: text };
  return { ...sections, extra: sections.extra.map((item) => (item.label === section ? { ...item, content: text } : item)) };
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
      return updateNode(nodeId, (n) => ({ ...n, sections: withSection(n.sections, section, trimBlankLines(content)) }));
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
      store.codeDirs.clear();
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
      const sections = store.project?.nodes.find((n) => n.meta.id === nodeId)?.sections;
      return sections === undefined ? null : sectionText(sections, section);
    },
    setCodeDir(path) {
      const root = store.project?.root ?? SAMPLE_ROOT;
      if (path === null) store.codeDirs.delete(root);
      else store.codeDirs.set(root, path);
    },
    setClaudeAvailable(available) {
      deps.setClaudeAvailable(available);
    },
  };
}
