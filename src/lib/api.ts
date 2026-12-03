/**
 * バックエンド呼び出しの唯一の入口。
 *
 * - Tauri の中で動いているときは Rust コマンドを呼ぶ
 * - ブラウザで `npm run dev` したとき（開発時のみ）は `src/mocks/mockBackend.ts` に差し替える。
 *   画面の見た目確認と E2E 用で、本番ビルドには含まれない
 *
 * コンポーネントは `invoke` を直接呼ばず、必ずこの `api` を使うこと。
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  ClaudeEventPayload,
  ClaudeRequest,
  ClaudeStatus,
  CreateNodeInput,
  CreateNodeResult,
  NodeMetaPatch,
  ProjectSettings,
  ProjectSnapshot,
  RecentProject,
  SectionKey,
} from "./types";

export const PROJECT_CHANGED_EVENT = "project-changed";
export const QUIT_REQUESTED_EVENT = "quit-requested";
export const CLAUDE_EVENT = "claude-event";

export interface Backend {
  /** フォルダ選択ダイアログを出す。キャンセルなら null。 */
  pickProjectFolder(): Promise<string | null>;
  /** プロジェクトを開いて監視を始める。最近開いた一覧にも記録される。 */
  openProject(path: string): Promise<ProjectSnapshot>;
  /** いま開いているプロジェクトを読み直す。開いていなければ null。 */
  getSnapshot(): Promise<ProjectSnapshot | null>;
  closeProject(): Promise<void>;
  listRecentProjects(): Promise<RecentProject[]>;
  forgetRecentProject(path: string): Promise<RecentProject[]>;

  /*
   * 書き込み系は、宛先のプロジェクト（スナップショットの `root`）を必ず渡す。
   * ノードは id だけで指すので、プロジェクトを切り替えた直後に前のプロジェクト宛ての保存が届くと、
   * 別プロジェクトの同じ id のノードに書いてしまう。root がいま開いているものと違えば
   * `project_changed` で失敗し、何も書かれない。
   */
  createNode(root: string, input: CreateNodeInput): Promise<CreateNodeResult>;
  /** 予測がロックされているときは `prediction_locked` で失敗する。 */
  /** section は決まった欄のキー（SectionKey）か、足した欄のラベル（rows にあるもの。無ければ invalid_input）。 */
  saveSection(
    root: string,
    nodeId: string,
    section: SectionKey | (string & {}),
    content: string,
  ): Promise<ProjectSnapshot>;
  updateNodeMeta(root: string, nodeId: string, patch: NodeMetaPatch): Promise<ProjectSnapshot>;
  /** YAML として読めない内容は `parse` で失敗し、ファイルは変わらない。 */
  saveConfig(root: string, nodeId: string, content: string): Promise<ProjectSnapshot>;
  saveSummary(root: string, nodeId: string, content: string): Promise<ProjectSnapshot>;
  /** run-notes.md（Claude がまとめた実行の記録）を保存。experiment だけ。 */
  saveRunNotes(root: string, nodeId: string, content: string): Promise<ProjectSnapshot>;
  /**
   * ノードを消す（フォルダはゴミ箱へ。完全には消さない）。子は消したノードの親につなぎ直す（親が無ければ親なし）。
   * issue が issue・出発点の下に入ることになるなら `invalid_input` で何もしない。issue から外れた実験の closes は false にする。
   */
  deleteNode(root: string, nodeId: string): Promise<ProjectSnapshot>;

  /** 既存の EXPERIMENTS.md と内容が違うときは overwrite=true でないと `already_exists`。 */
  generateExperimentsMd(root: string, overwrite: boolean): Promise<ProjectSnapshot>;
  /** 保存ダイアログを出して書き出す。保存先のパスを返す。キャンセルなら null。 */
  exportMarkdown(suggestedName: string, content: string): Promise<string | null>;

  /** figures/ 内の画像を data URL で返す。 */
  readFigure(nodeId: string, fileName: string): Promise<string>;
  /** Finder でノードのフォルダを開く。null ならプロジェクトフォルダ。 */
  revealInFinder(nodeId: string | null): Promise<void>;

  /** アプリの設定（機械ごと。プロジェクトのパスごとに保存）。 */
  getProjectSettings(root: string): Promise<ProjectSettings>;
  /** 実験コードのフォルダを選ぶダイアログ。キャンセルなら今のまま返す。 */
  pickCodeDir(root: string): Promise<ProjectSettings>;
  clearCodeDir(root: string): Promise<ProjectSettings>;

  /** 外部（Claude Code やエディタ）の変更で状態が変わったら呼ばれる。戻り値で購読解除。 */
  onProjectChanged(
    handler: (snapshot: ProjectSnapshot) => void,
  ): Promise<() => void>;

  /**
   * ウィンドウを閉じる・アプリを終了する操作（赤ボタン、⌘W、⌘Q）が来たら呼ばれる。
   * handler が true を返したら終了し、false なら開いたままにする。
   * 入力は少し待ってから自動保存するので、終了の前に保存を済ませる時間を作るためのもの。
   */
  onExitRequested(handler: () => Promise<boolean>): Promise<() => void>;

  /*
   * Claude 連携（サブスクの claude CLI を起動する）。Claude に渡す道具は読むだけで、
   * 下書きをファイルに書くのは saveSummary / saveConfig（人が保存を押したとき）。
   */
  /** claude CLI が見つかるか。見つからなければ直し方の説明つき。 */
  claudeStatus(): Promise<ClaudeStatus>;
  /**
   * 起動して runId を返す。出力は onClaudeEvent で届く（終わりの done / failed はちょうど 1 回）。
   * root がいま開いているものと違えば `project_changed`、動いている実行があれば `busy`。
   */
  claudeStart(root: string, request: ClaudeRequest): Promise<string>;
  /** 中止する。終わりの出来事として「中止しました」の failed が届く。 */
  claudeCancel(runId: string): Promise<void>;
  onClaudeEvent(handler: (payload: ClaudeEventPayload) => void): Promise<() => void>;
}

const tauriBackend: Backend = {
  pickProjectFolder: () => invoke("pick_project_folder"),
  openProject: (path) => invoke("open_project", { path }),
  getSnapshot: () => invoke("get_snapshot"),
  closeProject: () => invoke("close_project"),
  listRecentProjects: () => invoke("list_recent_projects"),
  forgetRecentProject: (path) => invoke("forget_recent_project", { path }),

  createNode: (root, input) => invoke("create_node", { root, input }),
  saveSection: (root, nodeId, section, content) =>
    invoke("save_section", { root, nodeId, section, content }),
  updateNodeMeta: (root, nodeId, patch) => invoke("update_node_meta", { root, nodeId, patch }),
  saveConfig: (root, nodeId, content) => invoke("save_config", { root, nodeId, content }),
  saveSummary: (root, nodeId, content) => invoke("save_summary", { root, nodeId, content }),
  saveRunNotes: (root, nodeId, content) => invoke("save_run_notes", { root, nodeId, content }),
  deleteNode: (root, nodeId) => invoke("delete_node", { root, nodeId }),

  generateExperimentsMd: (root, overwrite) =>
    invoke("generate_experiments_md", { root, overwrite }),
  exportMarkdown: (suggestedName, content) =>
    invoke("export_markdown", { suggestedName, content }),

  readFigure: (nodeId, fileName) => invoke("read_figure", { nodeId, fileName }),
  revealInFinder: (nodeId) => invoke("reveal_in_finder", { nodeId }),
  getProjectSettings: (root) => invoke("get_project_settings", { root }),
  pickCodeDir: (root) => invoke("pick_code_dir", { root }),
  clearCodeDir: (root) => invoke("clear_code_dir", { root }),

  onProjectChanged: async (handler) => {
    const unlisten = await listen<ProjectSnapshot>(PROJECT_CHANGED_EVENT, (event) =>
      handler(event.payload),
    );
    return unlisten;
  },

  claudeStatus: () => invoke("claude_status"),
  claudeStart: (root, request) => invoke("claude_start", { root, request }),
  claudeCancel: (runId) => invoke("claude_cancel", { runId }),
  onClaudeEvent: (handler) =>
    listen<ClaudeEventPayload>(CLAUDE_EVENT, (event) => handler(event.payload)),

  onExitRequested: async (handler) => {
    const decide = async (): Promise<void> => {
      if (await handler()) await invoke("quit_app");
      else await invoke("cancel_quit");
    };
    // 赤ボタン・⌘W。既定の「そのまま閉じる」を止めて、保存を済ませてから終了する
    const unlistenClose = await getCurrentWindow().onCloseRequested((event) => {
      event.preventDefault();
      void decide();
    });
    // ⌘Q（Rust 側の自前メニュー項目から届く）
    const unlistenQuit = await listen(QUIT_REQUESTED_EVENT, () => void decide());
    return () => {
      unlistenClose();
      unlistenQuit();
    };
  },
};

let backendPromise: Promise<Backend> | null = null;

function loadBackend(): Promise<Backend> {
  if (backendPromise) return backendPromise;
  if (isTauri()) {
    backendPromise = Promise.resolve(tauriBackend);
  } else if (import.meta.env.DEV) {
    backendPromise = import("../mocks/mockBackend").then((m) => m.createMockBackend());
  } else {
    backendPromise = Promise.reject(
      new Error("Tauri の外では動きません。`npm run tauri dev` で起動してください。"),
    );
  }
  return backendPromise;
}

export const api: Backend = {
  pickProjectFolder: () => loadBackend().then((b) => b.pickProjectFolder()),
  openProject: (path) => loadBackend().then((b) => b.openProject(path)),
  getSnapshot: () => loadBackend().then((b) => b.getSnapshot()),
  closeProject: () => loadBackend().then((b) => b.closeProject()),
  listRecentProjects: () => loadBackend().then((b) => b.listRecentProjects()),
  forgetRecentProject: (path) => loadBackend().then((b) => b.forgetRecentProject(path)),

  createNode: (root, input) => loadBackend().then((b) => b.createNode(root, input)),
  saveSection: (root, nodeId, section, content) =>
    loadBackend().then((b) => b.saveSection(root, nodeId, section, content)),
  updateNodeMeta: (root, nodeId, patch) =>
    loadBackend().then((b) => b.updateNodeMeta(root, nodeId, patch)),
  saveConfig: (root, nodeId, content) =>
    loadBackend().then((b) => b.saveConfig(root, nodeId, content)),
  saveSummary: (root, nodeId, content) =>
    loadBackend().then((b) => b.saveSummary(root, nodeId, content)),
  saveRunNotes: (root, nodeId, content) =>
    loadBackend().then((b) => b.saveRunNotes(root, nodeId, content)),
  deleteNode: (root, nodeId) => loadBackend().then((b) => b.deleteNode(root, nodeId)),

  generateExperimentsMd: (root, overwrite) =>
    loadBackend().then((b) => b.generateExperimentsMd(root, overwrite)),
  exportMarkdown: (suggestedName, content) =>
    loadBackend().then((b) => b.exportMarkdown(suggestedName, content)),

  readFigure: (nodeId, fileName) => loadBackend().then((b) => b.readFigure(nodeId, fileName)),
  revealInFinder: (nodeId) => loadBackend().then((b) => b.revealInFinder(nodeId)),
  getProjectSettings: (root) => loadBackend().then((b) => b.getProjectSettings(root)),
  pickCodeDir: (root) => loadBackend().then((b) => b.pickCodeDir(root)),
  clearCodeDir: (root) => loadBackend().then((b) => b.clearCodeDir(root)),

  onProjectChanged: (handler) => loadBackend().then((b) => b.onProjectChanged(handler)),
  onExitRequested: (handler) => loadBackend().then((b) => b.onExitRequested(handler)),

  claudeStatus: () => loadBackend().then((b) => b.claudeStatus()),
  claudeStart: (root, request) => loadBackend().then((b) => b.claudeStart(root, request)),
  claudeCancel: (runId) => loadBackend().then((b) => b.claudeCancel(runId)),
  onClaudeEvent: (handler) => loadBackend().then((b) => b.onClaudeEvent(handler)),
};
