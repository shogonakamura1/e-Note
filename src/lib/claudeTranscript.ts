/**
 * Claude とのやり取りの 1 回分（ターン）と、届いた出来事の反映。純粋関数のみ。入力を書き換えない。
 */
import type { ClaudeEvent, ClaudeMode } from "./types";

export type TurnStatus = "running" | "done" | "failed";

export interface ToolUse {
  name: string;
  detail: string;
}

export interface ClaudeTurn {
  runId: string;
  mode: ClaudeMode;
  /** 頼んだときのプロジェクト。下書きの保存はここ宛てに送る。 */
  root: string;
  /** 頼んだときに対象にしていたノード（無ければ null）。 */
  nodeId: string | null;
  /** 画面に出す「頼んだこと」（質問文や「0002 のサマリを下書き」）。 */
  label: string;
  status: TurnStatus;
  /** 届いた本文。done で最後の答えに置き換える。 */
  text: string;
  tools: ToolUse[];
  sessionId: string | null;
  error: string | null;
}

export interface StartTurnInput {
  runId: string;
  mode: ClaudeMode;
  root: string;
  nodeId: string | null;
  label: string;
}

export function startTurn(input: StartTurnInput): ClaudeTurn {
  return { ...input, status: "running", text: "", tools: [], sessionId: null, error: null };
}

export function applyClaudeEvent(turn: ClaudeTurn, event: ClaudeEvent): ClaudeTurn {
  if (turn.status !== "running") return turn;
  switch (event.kind) {
    case "started":
      return { ...turn, sessionId: event.sessionId };
    case "text":
      return { ...turn, text: turn.text + event.text };
    case "tool":
      return { ...turn, tools: [...turn.tools, { name: event.name, detail: event.detail }] };
    case "done":
      return {
        ...turn,
        status: "done",
        // 途中の「確認します」などを除いた最後の答え。空なら届いた本文を残す
        text: event.text.trim() === "" ? turn.text : event.text,
        sessionId: event.sessionId ?? turn.sessionId,
      };
    case "failed":
      return { ...turn, status: "failed", error: event.message };
  }
}

const FENCE = /```([A-Za-z]*)[^\n]*\n([\s\S]*?)```/g;

/** 最初の yaml（yml・言語名なし）のコードブロックの中身。無ければ null。 */
export function extractYamlBlock(text: string): string | null {
  for (const match of text.matchAll(FENCE)) {
    const lang = (match[1] ?? "").toLowerCase();
    if (lang === "yaml" || lang === "yml" || lang === "") return match[2] ?? "";
  }
  return null;
}

/** 変更案の説明だけ（最初の yaml のコードブロックを除く）。差分は別に見せるため。 */
export function withoutYamlBlock(text: string): string {
  for (const match of text.matchAll(FENCE)) {
    const lang = (match[1] ?? "").toLowerCase();
    if (lang === "yaml" || lang === "yml" || lang === "") {
      const start = match.index ?? 0;
      return `${text.slice(0, start)}${text.slice(start + match[0].length)}`.trim();
    }
  }
  return text.trim();
}

/** summary.md に入れる本文。答え全体が ```markdown で囲まれていたら外し、前後の空行を除いて末尾に改行を 1 つ。 */
export function extractSummaryBody(text: string): string {
  const trimmed = text.trim();
  const wrapped = /^```(?:markdown|md)?[^\n]*\n([\s\S]*?)\n?```$/.exec(trimmed);
  const body = (wrapped ? wrapped[1] ?? "" : trimmed).trim();
  return body === "" ? "" : `${body}\n`;
}
