/**
 * Claude のパネルの状態と操作。やり取り（ターン）はメモリにだけ持つ（アプリを閉じたら消える）。
 *
 * - 同時に動かすのは 1 つだけ（バックエンドも busy で断る）
 * - 自由な質問は、プロジェクトごとに会話を続ける（会話の id を覚えて resume）
 * - 下書き（サマリ・条件）は、人が「保存」を押したときだけファイルに書く。書き先は頼んだときのプロジェクト
 */
import { create } from "zustand";
import { api } from "../lib/api";
import { askPrompt, configPrompt, runNotesPrompt, summaryPrompt } from "../lib/claudePrompts";
import { applyClaudeEvent, extractSummaryBody, extractYamlBlock, startTurn, type ClaudeTurn } from "../lib/claudeTranscript";
import { errorMessage, type ClaudeMode, type ClaudeStatus, type ExperimentNode } from "../lib/types";
import { runCommand } from "./projectActions";
import { reportError } from "./toastStore";

export type DraftState = "saved" | "discarded";

export const CLAUDE_PANEL_DEFAULT_W = 380;
export const CLAUDE_PANEL_MIN_W = 300;
/** パネルを広げても、キャンバスにはこれだけ残す。 */
export const CANVAS_MIN_W = 420;
const WIDTH_KEY = "enote.claudePanelWidth";

/** パネルの幅を、最小〜（画面の幅 − キャンバスに残す幅）に収める。 */
export function clampPanelWidth(width: number, viewportWidth: number): number {
  const max = Math.max(CLAUDE_PANEL_MIN_W, viewportWidth - CANVAS_MIN_W);
  return Math.round(Math.min(max, Math.max(CLAUDE_PANEL_MIN_W, width)));
}

function loadPanelWidth(): number {
  try {
    const saved = Number(window.localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : CLAUDE_PANEL_DEFAULT_W;
  } catch {
    return CLAUDE_PANEL_DEFAULT_W;
  }
}

interface ClaudeStoreState {
  open: boolean;
  /** パネルの幅（px）。ドラッグで変えられ、次に開いたときも同じ幅（localStorage）。 */
  panelWidth: number;
  status: ClaudeStatus | null;
  turns: readonly ClaudeTurn[];
  /** 続けて聞くための会話の id（プロジェクトの root ごと）。 */
  sessions: Readonly<Record<string, string>>;
  /** 下書きを保存した・捨てた（runId ごと）。 */
  drafts: Readonly<Record<string, DraftState>>;
}

export const useClaudeStore = create<ClaudeStoreState>(() => ({
  open: false,
  panelWidth: typeof window === "undefined" ? CLAUDE_PANEL_DEFAULT_W : loadPanelWidth(),
  status: null,
  turns: [],
  sessions: {},
  drafts: {},
}));

const set = useClaudeStore.setState;
const get = useClaudeStore.getState;

let listening: Promise<void> | null = null;

/** バックエンドからの出来事を、runId の合うターンに反映する。1 回だけ購読する。 */
function ensureListening(): Promise<void> {
  listening ??= api
    .onClaudeEvent(({ runId, event }) => {
      set((s) => {
        const turns = s.turns.map((t) => (t.runId === runId ? applyClaudeEvent(t, event) : t));
        const turn = turns.find((t) => t.runId === runId);
        // 自由な質問の会話の id を覚える（次の質問で続けるため）
        if (turn?.mode !== "ask") return { turns };
        // 答えが届いたら会話の id を覚える。失敗したら忘れる（消えた会話を続けようとして失敗し続けないように）
        if (event.kind === "done" && turn.sessionId) {
          return { turns, sessions: { ...s.sessions, [turn.root]: turn.sessionId } };
        }
        if (event.kind === "failed") {
          const { [turn.root]: _forgotten, ...sessions } = s.sessions;
          return { turns, sessions };
        }
        return { turns };
      });
    })
    .then(() => undefined)
    .catch((error: unknown) => {
      listening = null;
      reportError(error);
    });
  return listening;
}

export function isClaudeRunning(turns: readonly ClaudeTurn[]): boolean {
  return turns.some((t) => t.status === "running");
}

export async function refreshClaudeStatus(): Promise<void> {
  try {
    set({ status: await api.claudeStatus() });
  } catch (error) {
    reportError(error);
  }
}

export function toggleClaudePanel(): void {
  const open = !get().open;
  set({ open });
  if (open) {
    void ensureListening();
    if (get().status === null || !get().status?.available) void refreshClaudeStatus();
  }
}

export function closeClaudePanel(): void {
  set({ open: false });
}

/** パネルの幅を変える。`persist` なら次に開いたときのために覚える（ドラッグの途中は覚えない）。 */
export function setPanelWidth(width: number, persist: boolean): void {
  const next = clampPanelWidth(width, typeof window === "undefined" ? Number.POSITIVE_INFINITY : window.innerWidth);
  set({ panelWidth: next });
  if (!persist) return;
  try {
    window.localStorage.setItem(WIDTH_KEY, String(next));
  } catch {
    // 覚えられなくても、いまの幅は変わっている（次に開いたときは元の幅）
  }
}

interface StartInput {
  mode: ClaudeMode;
  root: string;
  nodeId: string | null;
  label: string;
  prompt: string;
  /** 読むだけで足すフォルダ（実行の記録で実験コードのフォルダを渡す）。 */
  extraDirs?: string[];
}

async function start(input: StartInput): Promise<void> {
  // 確かめてからターンを足すまでを、await を挟まずに行う（二度押しで 2 つ起動しないように）
  if (isClaudeRunning(get().turns)) return;
  const runId = crypto.randomUUID();
  const resumeSessionId = input.mode === "ask" ? (get().sessions[input.root] ?? null) : null;
  set((s) => ({ turns: [...s.turns, startTurn({ runId, mode: input.mode, root: input.root, nodeId: input.nodeId, label: input.label })] }));
  try {
    await ensureListening();
    await api.claudeStart(input.root, { runId, mode: input.mode, prompt: input.prompt, resumeSessionId, extraDirs: input.extraDirs ?? [] });
  } catch (error) {
    const message = errorMessage(error);
    set((s) => ({
      turns: s.turns.map((t) => (t.runId === runId ? applyClaudeEvent(t, { kind: "failed", message }) : t)),
    }));
  }
}

export function askClaude(root: string, question: string, context: ExperimentNode | null): Promise<void> {
  return start({ mode: "ask", root, nodeId: context?.id ?? null, label: question.trim(), prompt: askPrompt(question, context) });
}

export function draftSummary(root: string, node: ExperimentNode, base: ExperimentNode | null): Promise<void> {
  return start({ mode: "summary", root, nodeId: node.id, label: `${node.id} の結果サマリを下書き`, prompt: summaryPrompt(node, base) });
}

export function draftConfig(root: string, node: ExperimentNode, base: ExperimentNode | null): Promise<void> {
  return start({ mode: "config", root, nodeId: node.id, label: `${node.id} の条件（config.yaml）の変更案`, prompt: configPrompt(node, base) });
}

/** 実験コードのフォルダとノードのファイルを読んで、実行した内容をまとめてもらう（保存は人が押したとき）。 */
export function draftRunNotes(root: string, node: ExperimentNode, codeDir: string): Promise<void> {
  return start({
    mode: "runNotes",
    root,
    nodeId: node.id,
    label: `${node.id} の実行の記録をまとめる`,
    prompt: runNotesPrompt(node, codeDir),
    extraDirs: [codeDir],
  });
}

export async function cancelClaude(): Promise<void> {
  const running = get().turns.find((t) => t.status === "running");
  if (!running) return;
  try {
    await api.claudeCancel(running.runId);
  } catch (error) {
    reportError(error);
  }
}

/** 次の質問から新しい会話にする（そのプロジェクトのやり取りの表示も片付ける）。 */
export function newConversation(root: string): void {
  set((s) => {
    const { [root]: _dropped, ...sessions } = s.sessions;
    return { sessions, turns: s.turns.filter((t) => t.root !== root || t.status === "running") };
  });
}

/** 下書きの中身（保存するもの）。保存できる形になっていなければ null。 */
export function draftContent(turn: ClaudeTurn): string | null {
  if (turn.status !== "done" || turn.nodeId === null) return null;
  if (turn.mode === "summary" || turn.mode === "runNotes") {
    const body = extractSummaryBody(turn.text);
    return body === "" ? null : body;
  }
  if (turn.mode === "config") return extractYamlBlock(turn.text);
  return null;
}

/** 人が「保存」を押した：頼んだときのプロジェクトの、頼んだノードに書く。 */
export async function saveDraft(turn: ClaudeTurn): Promise<boolean> {
  const content = draftContent(turn);
  const nodeId = turn.nodeId;
  if (content === null || nodeId === null) return false;
  const ok = await runCommand(() =>
    turn.mode === "summary"
      ? api.saveSummary(turn.root, nodeId, content)
      : turn.mode === "runNotes"
        ? api.saveRunNotes(turn.root, nodeId, content)
        : api.saveConfig(turn.root, nodeId, content),
  );
  if (ok) set((s) => ({ drafts: { ...s.drafts, [turn.runId]: "saved" } }));
  return ok;
}

export function discardDraft(runId: string): void {
  set((s) => ({ drafts: { ...s.drafts, [runId]: "discarded" } }));
}
