/**
 * 欄の並び（rows / hidden / kinds）・足した欄・`## 条件`・実行の記録・実験コードのフォルダ（2026-12-03）。
 * 本物（Rust）の規則をモックで再現できているかを確かめる。
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_KINDS, DEFAULT_ROWS, NEW_NODE_KINDS, type CreateNodeInput, type NodeLayout, type ProjectSnapshot } from "../lib/types";
import { SAMPLE_ROOT, parseNodeMd } from "./fixtures";
import { createMockBackend } from "./mockBackend";
import { runNotesAnswer } from "./mockClaude";
import type { MockNode } from "./fixtures";

const node = (s: ProjectSnapshot, id: string) => {
  const n = s.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};

const DEFAULT_LAYOUT: NodeLayout = { rows: [...DEFAULT_ROWS], hidden: [], kinds: { ...DEFAULT_KINDS } };

const childInput: CreateNodeInput = {
  parentId: null,
  title: "few-shot",
  slug: "few-shot",
  nodeType: "experiment",
  rationale: "例示で上がるか",
  body: "",
  parentSkip: null,
  closes: false,
  configFrom: null,
};

function nodeMd(frontmatter: string, body: string): string {
  return `---\nid: "0005"\ntitle: t\nparent: null\nstatus: draft\ntype: experiment\n${frontmatter}---\n\n${body}`;
}

async function openSample() {
  const backend = createMockBackend();
  const root = (await backend.openProject(SAMPLE_ROOT)).root;
  return { backend, root };
}

describe("モックの node.md の読み込み：欄の並び", () => {
  it("rows / hidden / kinds が無ければ既定。`## 条件` と足した欄は空", async () => {
    const s = await createMockBackend().openProject(SAMPLE_ROOT);
    expect(node(s, "0002").meta).toMatchObject(DEFAULT_LAYOUT);
    expect(node(s, "0002").sections).toMatchObject({ conditions: "", extra: [] });
    expect(node(s, "0002").runNotes).toBeNull();
  });

  it("rows・hidden・kinds を読み、`## 条件` と rows にある足した欄の見出しを読む", () => {
    const { meta, sections } = parseNodeMd(
      nodeMd(
        "rows: [rationale, question, prediction, 使ったプロンプト, conditions, results, gap, discussion]\nhidden: [question]\nkinds: { conditions: text }\n",
        "## 問い\nQ\n\n## 予測\nP\n\n## 条件\nこのプロンプトで聞いた\n\n## 使ったプロンプト\n抽出して\n## 無いラベル\nまだ使ったプロンプトの中身\n\n## 予測とのズレ\n\n## 考察\n",
      ),
    );
    expect(meta.rows).toEqual(["rationale", "question", "prediction", "使ったプロンプト", "conditions", "results", "gap", "discussion"]);
    expect(meta.hidden).toEqual(["question"]);
    expect(meta.kinds).toEqual({ conditions: "text", results: "runs" });
    expect(sections.conditions).toBe("このプロンプトで聞いた");
    expect(sections.extra).toEqual([{ label: "使ったプロンプト", content: "抽出して\n## 無いラベル\nまだ使ったプロンプトの中身" }]);
  });

  it("rows に無いラベルの見出しは、前の欄の中身のまま", () => {
    const { sections } = parseNodeMd(nodeMd("", "## 考察\nなぜなら\n## メモ\n続き\n"));
    expect(sections.discussion).toBe("なぜなら\n## メモ\n続き");
    expect(sections.extra).toEqual([]);
  });

  it("消せない欄が rows に無ければ既定の位置に補い、builtin の重複・不正なラベルは捨てる", () => {
    const { meta } = parseNodeMd(
      nodeMd("rows: [question, question, conditions, \"#見出し\", 問い, メモ, メモ, discussion]\n", ""),
    );
    expect(meta.rows).toEqual(["question", "prediction", "conditions", "gap", "メモ", "discussion"]);
  });

  it("kinds の none（まだ選んでいない）を読む", () => {
    const { meta } = parseNodeMd(nodeMd("kinds: { conditions: none, results: none }\n", ""));
    expect(meta.kinds).toEqual({ conditions: "none", results: "none" });
  });

  it("hidden の消せない欄・rows に無い欄は無視し、kinds の不正な値は既定に戻す", () => {
    const { meta } = parseNodeMd(nodeMd("hidden: [prediction, question, メモ]\nkinds: { conditions: yaml, results: text }\n", ""));
    expect(meta.hidden).toEqual(["question"]);
    expect(meta.kinds).toEqual({ conditions: "config", results: "text" });
  });

  it("issue と出発点は既定の並びで、`## 条件` は見出しとして読まない", () => {
    const { meta, sections } = parseNodeMd(
      '---\nid: "0006"\ntitle: i\nparent: null\nstatus: open\ntype: issue\nrows: [prediction, gap, discussion]\n---\n\n## 問い\n内容\n## 条件\n続き\n',
    );
    expect(meta).toMatchObject(DEFAULT_LAYOUT);
    expect(sections.question).toBe("内容\n## 条件\n続き");
    expect(sections.conditions).toBe("");
  });
});

describe("モックの saveSection：`## 条件` と足した欄", () => {
  it("条件の文章を保存できる（config.yaml は変わらない）", async () => {
    const { backend, root } = await openSample();
    const before = node(await backend.getSnapshot() as ProjectSnapshot, "0003").configRaw;
    const s = await backend.saveSection(root, "0003", "conditions", "\nこのプロンプトで聞いた\n");
    expect(node(s, "0003").sections.conditions).toBe("このプロンプトで聞いた");
    expect(node(s, "0003").configRaw).toBe(before);
  });

  it("rows にある足した欄はラベルで保存できる。無いラベル・決まった欄でない名前は invalid_input", async () => {
    const { backend, root } = await openSample();
    await backend.updateNodeMeta(root, "0003", { layout: { ...DEFAULT_LAYOUT, rows: [...DEFAULT_ROWS, "メモ"] } });
    const s = await backend.saveSection(root, "0003", "メモ", "気づいたこと");
    expect(node(s, "0003").sections.extra).toEqual([{ label: "メモ", content: "気づいたこと" }]);
    await expect(backend.saveSection(root, "0003", "無いラベル", "x")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSection(root, "0003", "results", "x")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSection(root, "0003", "rationale", "x")).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("見出しとして読む行（決まった欄・条件・足した欄）と同じ行は書けない", async () => {
    const { backend, root } = await openSample();
    await backend.updateNodeMeta(root, "0003", { layout: { ...DEFAULT_LAYOUT, rows: [...DEFAULT_ROWS, "メモ"] } });
    await expect(backend.saveSection(root, "0003", "discussion", "a\n## 条件\nb")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSection(root, "0003", "discussion", "a\n## メモ")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSection(root, "0003", "discussion", "a\n## 考察")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSection(root, "0003", "discussion", "a\n## 別の見出し")).resolves.toBeTruthy();
  });

  it("issue に条件の文章は書けない", async () => {
    const { backend, root } = await openSample();
    await expect(backend.saveSection(root, "0004", "conditions", "x")).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("モックの updateNodeMeta：layout", () => {
  it("並び・消した欄・種類をまとめて置き換える。足した欄は空で増える", async () => {
    const { backend, root } = await openSample();
    const layout: NodeLayout = {
      rows: ["prediction", "question", " 使ったプロンプト ", "conditions", "results", "gap", "discussion"],
      hidden: ["question"],
      kinds: { conditions: "text", results: "text" },
    };
    const s = await backend.updateNodeMeta(root, "0003", { layout });
    expect(node(s, "0003").meta).toMatchObject({
      rows: ["prediction", "question", "使ったプロンプト", "conditions", "results", "gap", "discussion"],
      hidden: ["question"],
      kinds: { conditions: "text", results: "text" },
    });
    expect(node(s, "0003").sections.extra).toEqual([{ label: "使ったプロンプト", content: "" }]);
  });

  it("決まった欄を並びから外しても中身は残る（戻すとそのまま出る）", async () => {
    const { backend, root } = await openSample();
    const question = node((await backend.getSnapshot()) as ProjectSnapshot, "0003").sections.question;
    await backend.updateNodeMeta(root, "0003", { layout: { ...DEFAULT_LAYOUT, rows: ["prediction", "gap", "discussion"] } });
    const s = await backend.updateNodeMeta(root, "0003", { layout: DEFAULT_LAYOUT });
    expect(node(s, "0003").sections.question).toBe(question);
  });

  it.each<[string, Partial<NodeLayout>]>([
    ["消せない欄が並びに無い", { rows: ["rationale", "question", "prediction", "conditions", "results", "gap"] }],
    ["決まった欄が 2 回ある", { rows: [...DEFAULT_ROWS, "question"] }],
    ["消せない欄を消す", { hidden: ["discussion"] }],
    ["並びに無い欄を消す", { rows: ["prediction", "gap", "discussion"], hidden: ["question"] }],
    ["空のラベル", { rows: [...DEFAULT_ROWS, "  "] }],
    ["31 文字のラベル", { rows: [...DEFAULT_ROWS, "あ".repeat(31)] }],
    ["改行を含むラベル", { rows: [...DEFAULT_ROWS, "メ\nモ"] }],
    ["# で始まるラベル", { rows: [...DEFAULT_ROWS, "#メモ"] }],
    ["見出しと同じラベル", { rows: [...DEFAULT_ROWS, "予測とのズレ"] }],
    ["決まった欄のキーと同じラベル", { rows: [...DEFAULT_ROWS.filter((r) => r !== "results"), "prediction"] }],
    ["同じラベルが 2 つ", { rows: [...DEFAULT_ROWS, "メモ", "メモ "] }],
    ["種類の値が不正", { kinds: { conditions: "yaml", results: "runs" } as unknown as NodeLayout["kinds"] }],
    ["結果の種類が不正", { kinds: { conditions: "none", results: "config" } as unknown as NodeLayout["kinds"] }],
  ])("%s は invalid_input", async (_, patch) => {
    const { backend, root } = await openSample();
    await expect(backend.updateNodeMeta(root, "0003", { layout: { ...DEFAULT_LAYOUT, ...patch } })).rejects.toMatchObject({
      code: "invalid_input",
    });
  });

  it("種類を none（空に戻す）にできる", async () => {
    const { backend, root } = await openSample();
    const s = await backend.updateNodeMeta(root, "0003", { layout: { ...DEFAULT_LAYOUT, kinds: NEW_NODE_KINDS } });
    expect(node(s, "0003").meta.kinds).toEqual(NEW_NODE_KINDS);
  });

  it("30 文字のラベルは使える", async () => {
    const { backend, root } = await openSample();
    const label = "あ".repeat(30);
    const s = await backend.updateNodeMeta(root, "0003", { layout: { ...DEFAULT_LAYOUT, rows: [...DEFAULT_ROWS, label] } });
    expect(node(s, "0003").meta.rows).toContain(label);
  });

  it("足した欄を並びから外す：空なら取り除き、中身があれば invalid_input（隠してもらう）", async () => {
    const { backend, root } = await openSample();
    const withTwo = { ...DEFAULT_LAYOUT, rows: [...DEFAULT_ROWS, "空のメモ", "メモ"] };
    await backend.updateNodeMeta(root, "0003", { layout: withTwo });
    await backend.saveSection(root, "0003", "メモ", "中身");
    const s = await backend.updateNodeMeta(root, "0003", { layout: { ...withTwo, rows: [...DEFAULT_ROWS, "メモ"] } });
    expect(node(s, "0003").meta.rows).not.toContain("空のメモ");
    expect(node(s, "0003").sections.extra).toEqual([{ label: "メモ", content: "中身" }]);
    await expect(backend.updateNodeMeta(root, "0003", { layout: DEFAULT_LAYOUT })).rejects.toMatchObject({ code: "invalid_input" });
    const hidden = await backend.updateNodeMeta(root, "0003", { layout: { ...withTwo, rows: [...DEFAULT_ROWS, "メモ"], hidden: ["メモ"] } });
    expect(node(hidden, "0003").meta.hidden).toEqual(["メモ"]);
    expect(node(hidden, "0003").sections.extra).toEqual([{ label: "メモ", content: "中身" }]);
  });

  it("issue と出発点の並びは変えられない", async () => {
    const { backend, root } = await openSample();
    await expect(backend.updateNodeMeta(root, "0004", { layout: DEFAULT_LAYOUT })).rejects.toMatchObject({ code: "invalid_input" });
    const { nodeId } = await backend.createNode(root, { ...childInput, nodeType: "start", slug: "start", rationale: "", body: "なぜ" });
    await expect(backend.updateNodeMeta(root, nodeId, { layout: DEFAULT_LAYOUT })).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("モックの createNode：欄の並びを写す", () => {
  const custom: NodeLayout = {
    rows: ["rationale", "prediction", "使ったプロンプト", "conditions", "results", "gap", "discussion", "メモ"],
    hidden: ["メモ"],
    kinds: { conditions: "text", results: "text" },
  };

  async function withCustomParent() {
    const { backend, root } = await openSample();
    // 0001 は考察済み（ゲートなし）
    await backend.updateNodeMeta(root, "0001", { layout: custom });
    await backend.saveSection(root, "0001", "使ったプロンプト", "抽出して");
    await backend.saveSection(root, "0001", "conditions", "親の条件の文章");
    return { backend, root };
  }

  it("親の実験の rows / hidden / kinds を写す。足した欄はラベルだけで中身は空、条件の文章も写さない", async () => {
    const { backend, root } = await withCustomParent();
    const { snapshot, nodeId } = await backend.createNode(root, { ...childInput, parentId: "0001" });
    expect(node(snapshot, nodeId).meta).toMatchObject(custom);
    expect(node(snapshot, nodeId).sections.extra).toEqual([
      { label: "使ったプロンプト", content: "" },
      { label: "メモ", content: "" },
    ]);
    expect(node(snapshot, nodeId).sections.conditions).toBe("");
  });

  it("issue から作る実験は、比較相手（issue の親の実験）の並びを写す", async () => {
    const { backend, root } = await withCustomParent();
    const { snapshot, nodeId } = await backend.createNode(root, { ...childInput, parentId: "0004" });
    expect(node(snapshot, nodeId).meta).toMatchObject(custom);
  });

  it("引き継ぐ相手が無い実験（出発点の下・親のない実験）は既定の並びで、条件と結果は空（none）。issue と出発点は既定", async () => {
    const { backend, root } = await withCustomParent();
    const start = await backend.createNode(root, { ...childInput, nodeType: "start", slug: "start", rationale: "", body: "なぜ", configFrom: "0001" });
    expect(node(start.snapshot, start.nodeId).meta).toMatchObject(DEFAULT_LAYOUT);
    const fresh = { ...DEFAULT_LAYOUT, kinds: NEW_NODE_KINDS };
    const underStart = await backend.createNode(root, { ...childInput, slug: "under-start", parentId: start.nodeId });
    expect(node(underStart.snapshot, underStart.nodeId).meta).toMatchObject(fresh);
    const rootExperiment = await backend.createNode(root, { ...childInput, slug: "root", configFrom: "0001" });
    expect(node(rootExperiment.snapshot, rootExperiment.nodeId).meta).toMatchObject(fresh);
    const bare = await backend.createNode(root, { ...childInput, slug: "bare" });
    expect(node(bare.snapshot, bare.nodeId).meta).toMatchObject(fresh);
    // 引き継いだ実験の子は、その実験の種類（none）をそのまま写す
    const grandchild = await backend.createNode(root, {
      ...childInput,
      slug: "grandchild",
      parentId: underStart.nodeId,
      parentSkip: { reason: "後で", triggerType: "next_child" },
    });
    expect(node(grandchild.snapshot, grandchild.nodeId).meta.kinds).toEqual(NEW_NODE_KINDS);
    const issue = await backend.createNode(root, { ...childInput, nodeType: "issue", slug: "idea", rationale: "", body: "x", parentId: "0001" });
    expect(node(issue.snapshot, issue.nodeId).meta).toMatchObject(DEFAULT_LAYOUT);
  });
});

describe("モックの実行の記録（run-notes.md）", () => {
  it("実験に保存でき、結果が入ったかどうかには関係しない", async () => {
    const { backend, root } = await openSample();
    const s = await backend.saveRunNotes(root, "0003", "### 実行したもの\n- scripts/run.py");
    expect(node(s, "0003").runNotes).toBe("### 実行したもの\n- scripts/run.py");
    expect(node(s, "0003").hasResults).toBe(false);
    expect(node(s, "0003").meta.status).toBe("planned");
  });

  it("issue と出発点には保存できない", async () => {
    const { backend, root } = await openSample();
    await expect(backend.saveRunNotes(root, "0004", "x")).rejects.toMatchObject({ code: "invalid_input" });
    const { nodeId } = await backend.createNode(root, { ...childInput, nodeType: "start", slug: "start", rationale: "", body: "なぜ" });
    await expect(backend.saveRunNotes(root, nodeId, "x")).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("別のプロジェクト宛ては project_changed", async () => {
    const { backend } = await openSample();
    await expect(backend.saveRunNotes("/somewhere/else", "0003", "x")).rejects.toMatchObject({ code: "project_changed" });
  });
});

describe("モックの実験コードのフォルダ（アプリの設定）", () => {
  it("最初は未設定。選ぶと決まったパス、外すと null。プロジェクトごとに持つ", async () => {
    const backend = createMockBackend();
    expect(await backend.getProjectSettings(SAMPLE_ROOT)).toEqual({ codeDir: null });
    expect(await backend.pickCodeDir(SAMPLE_ROOT)).toEqual({ codeDir: `${SAMPLE_ROOT}-code` });
    expect(await backend.getProjectSettings(SAMPLE_ROOT)).toEqual({ codeDir: `${SAMPLE_ROOT}-code` });
    expect(await backend.getProjectSettings("/Users/demo/research/other")).toEqual({ codeDir: null });
    expect(await backend.clearCodeDir(SAMPLE_ROOT)).toEqual({ codeDir: null });
    expect(await backend.getProjectSettings(SAMPLE_ROOT)).toEqual({ codeDir: null });
  });

  it("window.__enoteMock.setCodeDir で、開いているプロジェクトの設定を変えられる", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    window.__enoteMock?.setCodeDir("/Users/demo/code/extract");
    expect(await backend.getProjectSettings(SAMPLE_ROOT)).toEqual({ codeDir: "/Users/demo/code/extract" });
    window.__enoteMock?.setCodeDir(null);
    expect(await backend.getProjectSettings(SAMPLE_ROOT)).toEqual({ codeDir: null });
  });
});

describe("モックの Claude：実行の記録", () => {
  const request = { runId: "run-1", mode: "runNotes" as const, prompt: "nodes/0002-list-format/ の実験で", resumeSessionId: null };

  it("extraDirs は絶対パスだけ（それ以外は invalid_input）", async () => {
    const { backend, root } = await openSample();
    await expect(backend.claudeStart(root, { ...request, extraDirs: ["relative/code"] })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.claudeStart(root, { ...request, extraDirs: [`${root}-code`] })).resolves.toBe("run-1");
    await backend.claudeCancel("run-1");
  });

  it("答えは ### から始まる短い Markdown で、ノードの runs とコードのフォルダを使う", () => {
    const sample: MockNode = {
      dirName: "0002-list-format",
      meta: parseNodeMd(nodeMd("", "")).meta,
      sections: parseNodeMd(nodeMd("", "")).sections,
      configRaw: "model:\n  name: qwen3-32b\ndata:\n  dataset: sample-records-v2\n",
      summary: null,
      runNotes: null,
      runs: [
        { name: "seed0", metrics: { exact_match: 0.66 }, error: null, hasOutputs: true },
        { name: "seed1", metrics: { exact_match: 0.7 }, error: null, hasOutputs: false },
      ],
      figures: [],
    };
    const answer = runNotesAnswer(sample, "/Users/demo/research/llm-prompt-study-code");
    expect(answer.startsWith("### ")).toBe(true);
    expect(answer).not.toMatch(/^#{1,2} /m);
    expect(answer).toContain("nodes/0002-list-format/runs/seed0/metrics.json");
    expect(answer).toContain("nodes/0002-list-format/config.yaml");
    expect(answer).toContain("sample-records-v2");
    expect(answer).toContain("分からない");
    expect(runNotesAnswer(sample, null)).toContain("実験コードのフォルダ");
  });
});
