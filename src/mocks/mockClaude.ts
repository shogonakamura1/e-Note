/**
 * Claude 連携の開発用モック。本物の claude CLI は呼ばず、本物と同じ順序で出来事を流す
 * （started → tool → text… → done、中止なら failed）。答えの中身は決め打ちの「それらしい」もの。
 */
import { formatMetric, summarizeRuns } from "../lib/stats";
import type { ClaudeEvent, ClaudeEventPayload, ClaudeRequest, ClaudeStatus } from "../lib/types";
import type { MockNode } from "./fixtures";
import { fail } from "./mockOps";

const CHUNK_MS = 25;
const CHUNK_CHARS = 12;
const MOCK_CLAUDE_PATH = "/Users/demo/.local/bin/claude";

export interface MockClaudeDeps {
  /** いま開いているプロジェクトの root とノード。開いていなければ null。 */
  project: () => { root: string; nodes: readonly MockNode[] } | null;
}

export interface MockClaude {
  claudeStatus(): Promise<ClaudeStatus>;
  claudeStart(root: string, request: ClaudeRequest): Promise<string>;
  claudeCancel(runId: string): Promise<void>;
  onClaudeEvent(handler: (payload: ClaudeEventPayload) => void): Promise<() => void>;
  /** 見つからない状態を模す（E2E・見た目の確認用）。 */
  setAvailable(available: boolean): void;
}

function nodeFromPrompt(prompt: string, nodes: readonly MockNode[]): MockNode | null {
  const dir = /nodes\/([^/\s]+)\//.exec(prompt)?.[1];
  return nodes.find((n) => n.dirName === dir) ?? null;
}

function summaryAnswer(node: MockNode | null): string {
  if (node === null) return "## 結果サマリ\n\n（対象のノードが見つかりませんでした）\n";
  const table = summarizeRuns(node.runs);
  const lines = table.summaries.map((s) => {
    const values = table.rows.map((r) => `${r.run} ${r.values[s.name] ?? "—"}`).join("、");
    const std = s.std === null ? "" : ` ± ${formatMetric(s.std)}`;
    return `- ${s.name}：平均 ${s.mean === null ? "—" : formatMetric(s.mean)}${std}（n=${s.count}。${values}）`;
  });
  return `## 結果サマリ\n\n${lines.join("\n")}\n\n（開発用モックが書いた下書きです）\n`;
}

function configAnswer(node: MockNode | null): string {
  const raw = node?.configRaw ?? "";
  const changed = raw.replace(/^(\s*temperature:\s*)[0-9.]+/m, "$10.3");
  return `\`\`\`yaml\n${changed}\`\`\`\n変えたキー：generation.temperature（→ 0.3）。判断理由に書かれた値に合わせました。（開発用モック）`;
}

function askAnswer(prompt: string): string {
  const question = prompt.split("\n").filter((l) => l.trim() !== "").pop() ?? "";
  return `（開発用モックの答えです）「${question}」について、ファイルにある事実を確かめました。解釈はあなたの考察に書いてください。`;
}

function toolsFor(request: ClaudeRequest, node: MockNode | null): ClaudeEvent[] {
  if (node === null) return [{ kind: "tool", name: "Glob", detail: "nodes/*/node.md" }];
  const dir = `nodes/${node.dirName}`;
  if (request.mode === "config") return [{ kind: "tool", name: "Read", detail: `${dir}/config.yaml` }];
  return node.runs.map((r) => ({ kind: "tool", name: "Read", detail: `${dir}/runs/${r.name}/metrics.json` }));
}

function newSessionId(): string {
  return crypto.randomUUID();
}

export function createMockClaude(deps: MockClaudeDeps): MockClaude {
  const handlers = new Set<(payload: ClaudeEventPayload) => void>();
  let available = true;
  let current: { runId: string; cancelled: boolean } | null = null;

  const send = (runId: string, event: ClaudeEvent) => {
    for (const h of handlers) h({ runId, event });
  };

  async function play(runId: string, request: ClaudeRequest, run: { cancelled: boolean }) {
    const project = deps.project();
    const node = project === null ? null : nodeFromPrompt(request.prompt, project.nodes);
    const answer =
      request.mode === "summary" ? summaryAnswer(node) : request.mode === "config" ? configAnswer(node) : askAnswer(request.prompt);
    const sessionId = request.resumeSessionId ?? newSessionId();
    const steps: ClaudeEvent[] = [
      { kind: "started", sessionId, model: "claude-mock" },
      ...toolsFor(request, node),
      ...Array.from({ length: Math.ceil(answer.length / CHUNK_CHARS) }, (_, i) => ({
        kind: "text" as const,
        text: answer.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS),
      })),
    ];
    for (const step of steps) {
      await new Promise((resolve) => setTimeout(resolve, CHUNK_MS));
      if (run.cancelled) {
        current = null;
        send(runId, { kind: "failed", message: "中止しました。" });
        return;
      }
      send(runId, step);
    }
    current = null;
    send(runId, { kind: "done", text: answer, sessionId: request.mode === "ask" ? sessionId : null });
  }

  return {
    async claudeStatus() {
      return available
        ? { available: true, path: MOCK_CLAUDE_PATH, message: null }
        : {
            available: false,
            path: null,
            message: "claude CLI（Claude Code）が見つかりません。ターミナルで Claude Code をインストールし、claude を一度起動してログインしてから、もう一度開いてください。",
          };
    },
    async claudeStart(root, request) {
      const project = deps.project();
      if (project === null) fail("no_project", "プロジェクトが開かれていません。フォルダを開いてください。");
      if (project.root !== root) fail("project_changed", "別のプロジェクトに切り替わったため保存しませんでした");
      if (!available) fail("not_found", "claude CLI（Claude Code）が見つかりません。");
      if (current !== null) fail("busy", "Claude が動いています。終わるか中止してから、もう一度頼んでください。");
      const run = { runId: request.runId, cancelled: false };
      current = run;
      void play(request.runId, request, run);
      return request.runId;
    },
    async claudeCancel(runId) {
      if (current?.runId === runId) current.cancelled = true;
    },
    async onClaudeEvent(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    setAvailable(value) {
      available = value;
    },
  };
}
