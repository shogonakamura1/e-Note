import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeEventPayload, ClaudeRequest } from "../lib/types";
import { makeNode, makeRun, makeSnapshot } from "../lib/testFixtures";

const fake = vi.hoisted(() => ({
  handler: null as ((p: ClaudeEventPayload) => void) | null,
  starts: [] as Array<{ root: string; request: ClaudeRequest }>,
  startError: null as unknown,
  saved: [] as Array<{ kind: string; root: string; nodeId: string; content: string }>,
}));

vi.mock("../lib/api", () => ({
  api: {
    onClaudeEvent: async (h: (p: ClaudeEventPayload) => void) => {
      fake.handler = h;
      return () => {};
    },
    claudeStatus: async () => ({ available: true, path: "/bin/claude", message: null }),
    claudeStart: async (root: string, request: ClaudeRequest) => {
      if (fake.startError) throw fake.startError;
      fake.starts.push({ root, request });
      return request.runId;
    },
    claudeCancel: async () => {},
    saveSummary: async (root: string, nodeId: string, content: string) => {
      fake.saved.push({ kind: "summary", root, nodeId, content });
      return makeSnapshot([], { root, revision: 10 });
    },
    saveConfig: async (root: string, nodeId: string, content: string) => {
      fake.saved.push({ kind: "config", root, nodeId, content });
      return makeSnapshot([], { root, revision: 11 });
    },
  },
}));

const {
  CANVAS_MIN_W,
  CLAUDE_PANEL_MIN_W,
  askClaude,
  clampPanelWidth,
  draftConfig,
  draftContent,
  draftSummary,
  newConversation,
  saveDraft,
  setPanelWidth,
  useClaudeStore,
} = await import("./claudeStore");

const emit = (runId: string, event: ClaudeEventPayload["event"]) => fake.handler?.({ runId, event });
const SESSION = "3fdff685-307a-405f-987c-851deeea9fa8";
const node = makeNode({ id: "0002", dirName: "0002-x", runs: [makeRun("seed0", { acc: 1 })], meta: { rationale: "temperature を 0.3 に" } });

beforeEach(() => {
  useClaudeStore.setState({ open: true, status: null, turns: [], sessions: {}, drafts: {} });
  fake.starts.length = 0;
  fake.saved.length = 0;
  fake.startError = null;
});

describe("自由な質問", () => {
  it("最初は新しい会話で始め、答えが届いたら会話の id を覚えて次の質問で続ける", async () => {
    await askClaude("/p", "ばらつきは？", null);
    const first = fake.starts[0]?.request;
    expect(first).toMatchObject({ mode: "ask", resumeSessionId: null, prompt: "ばらつきは？" });
    emit(first!.runId, { kind: "started", sessionId: SESSION, model: null });
    emit(first!.runId, { kind: "text", text: "小さい" });
    emit(first!.runId, { kind: "done", text: "小さいです", sessionId: SESSION });
    expect(useClaudeStore.getState().turns[0]).toMatchObject({ status: "done", text: "小さいです" });

    await askClaude("/p", "なぜ？", null);
    expect(fake.starts[1]?.request.resumeSessionId).toBe(SESSION);
    // 別のプロジェクトでは続けない
    emit(fake.starts[1]!.request.runId, { kind: "done", text: "x", sessionId: SESSION });
    await askClaude("/q", "これは？", null);
    expect(fake.starts[2]?.request.resumeSessionId).toBeNull();
  });

  it("動いているあいだは次を頼まない", async () => {
    await askClaude("/p", "1つ目", null);
    await askClaude("/p", "2つ目", null);
    expect(fake.starts).toHaveLength(1);
  });

  it("二度押し（待たずに 2 回）でも 1 つしか起動しない", async () => {
    await Promise.all([askClaude("/p", "1つ目", null), askClaude("/p", "2つ目", null)]);
    expect(fake.starts).toHaveLength(1);
    expect(useClaudeStore.getState().turns).toHaveLength(1);
  });

  it("続けた会話が失敗したら会話の id を忘れ、次は新しい会話で始める", async () => {
    useClaudeStore.setState({ sessions: { "/p": SESSION } });
    await askClaude("/p", "続き", null);
    expect(fake.starts[0]?.request.resumeSessionId).toBe(SESSION);
    emit(fake.starts[0]!.request.runId, { kind: "failed", message: "No conversation found" });
    expect(useClaudeStore.getState().sessions).toEqual({});
    await askClaude("/p", "もう一度", null);
    expect(fake.starts[1]?.request.resumeSessionId).toBeNull();
  });

  it("起動に失敗したらそのターンを失敗にして、理由を見せる", async () => {
    fake.startError = { code: "busy", message: "Claude が動いています。" };
    await askClaude("/p", "質問", null);
    expect(useClaudeStore.getState().turns[0]).toMatchObject({ status: "failed", error: "Claude が動いています。" });
  });

  it("新しい会話にすると、そのプロジェクトの会話の id とやり取りを片付ける", async () => {
    useClaudeStore.setState({ sessions: { "/p": SESSION, "/q": SESSION } });
    await askClaude("/p", "質問", null);
    emit(fake.starts[0]!.request.runId, { kind: "done", text: "答え", sessionId: SESSION });
    newConversation("/p");
    expect(useClaudeStore.getState().sessions).toEqual({ "/q": SESSION });
    expect(useClaudeStore.getState().turns).toEqual([]);
  });
});

describe("パネルの幅", () => {
  it("最小の幅と、キャンバスに残す幅の間に収める", () => {
    expect(clampPanelWidth(100, 1440)).toBe(CLAUDE_PANEL_MIN_W);
    expect(clampPanelWidth(500, 1440)).toBe(500);
    expect(clampPanelWidth(5000, 1440)).toBe(1440 - CANVAS_MIN_W);
    // 画面がとても狭くても最小の幅は保つ
    expect(clampPanelWidth(500, 600)).toBe(CLAUDE_PANEL_MIN_W);
  });

  it("覚えるのは指を離したときだけ", () => {
    // Node の組み込み localStorage が jsdom のものを覆うことがあるので、素直な実装に差し替える（projectStore.test と同じ）
    const data = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
      },
    });
    setPanelWidth(520, false);
    expect(useClaudeStore.getState().panelWidth).toBe(520);
    expect(window.localStorage.getItem("enote.claudePanelWidth")).toBeNull();
    setPanelWidth(540, true);
    expect(window.localStorage.getItem("enote.claudePanelWidth")).toBe("540");
  });
});

describe("下書き", () => {
  it("サマリの下書きは、保存を押すと頼んだプロジェクトのノードの summary.md に書く", async () => {
    await draftSummary("/p", node, null);
    const runId = fake.starts[0]!.request.runId;
    expect(fake.starts[0]?.request).toMatchObject({ mode: "summary", resumeSessionId: null });
    emit(runId, { kind: "done", text: "```markdown\n## 結果サマリ\n- acc 1\n```", sessionId: null });
    const turn = useClaudeStore.getState().turns[0]!;
    expect(await saveDraft(turn)).toBe(true);
    expect(fake.saved).toEqual([{ kind: "summary", root: "/p", nodeId: "0002", content: "## 結果サマリ\n- acc 1\n" }]);
    expect(useClaudeStore.getState().drafts[runId]).toBe("saved");
  });

  it("条件の変更案は yaml のコードブロックだけを config.yaml に書く", async () => {
    await draftConfig("/p", node, null);
    const runId = fake.starts[0]!.request.runId;
    emit(runId, { kind: "done", text: "```yaml\ngeneration:\n  temperature: 0.3\n```\n変えたのは temperature", sessionId: null });
    const turn = useClaudeStore.getState().turns[0]!;
    expect(draftContent(turn)).toBe("generation:\n  temperature: 0.3\n");
    await saveDraft(turn);
    expect(fake.saved[0]).toMatchObject({ kind: "config", nodeId: "0002", content: "generation:\n  temperature: 0.3\n" });
  });

  it("終わっていない・中身が無い下書きは保存しない", async () => {
    await draftConfig("/p", node, null);
    const running = useClaudeStore.getState().turns[0]!;
    expect(draftContent(running)).toBeNull();
    emit(running.runId, { kind: "done", text: "値が決められませんでした", sessionId: null });
    expect(await saveDraft(useClaudeStore.getState().turns[0]!)).toBe(false);
    expect(fake.saved).toEqual([]);
  });
});
