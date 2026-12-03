import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_KINDS, DEFAULT_ROWS, type BackendError, type CreateNodeInput, type ProjectSnapshot } from "../lib/types";
import { ROOT_CONFIG_SKELETON, SAMPLE_ROOT, parseNodeMd } from "./fixtures";
import { FRESH_ROOT, createMockBackend } from "./mockBackend";
import { parseMiniYaml } from "./miniYaml";

const node = (s: ProjectSnapshot, id: string) => {
  const n = s.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};

const childInput = {
  title: "few-shot",
  slug: "few-shot",
  nodeType: "experiment" as const,
  rationale: "例示で上がるか",
  body: "",
  closes: false,
  configFrom: null,
};

const issueInput = {
  title: "few-shotも試したい",
  slug: "few-shot-idea",
  nodeType: "issue" as const,
  rationale: "",
  body: "例示を足したら複数化合物でも取りこぼさないか",
  parentSkip: null,
  closes: false,
  configFrom: null,
};

describe("モックの初期データ（samples/llm-prompt-study と同じ）", () => {
  let snapshot: ProjectSnapshot;
  beforeEach(async () => {
    snapshot = await createMockBackend().openProject(SAMPLE_ROOT);
  });

  it("4 ノードを読み、ロック済みの予測を引き取る", () => {
    expect(snapshot.nodes.map((n) => n.id)).toEqual(["0001", "0002", "0003", "0004"]);
    expect(node(snapshot, "0001").predictionState).toBe("locked");
    expect(node(snapshot, "0003").predictionState).toBe("open");
  });

  it("ゲートは 0002 と 0003 が required、issue（0004）は clear", () => {
    expect(node(snapshot, "0001").gate).toBe("clear");
    expect(node(snapshot, "0002").gate).toBe("required");
    expect(node(snapshot, "0003").gate).toBe("required");
    expect(node(snapshot, "0004").gate).toBe("clear");
  });

  it("config.yaml を値として読める", () => {
    expect(node(snapshot, "0003").config).toMatchObject({ generation: { temperature: 0.2 }, run: { seeds: [0, 1] } });
  });
});

describe("モックの createNode", () => {
  it("親のゲートが required でスキップが無ければ gate_required", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await expect(backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: "0002", parentSkip: null })).rejects.toMatchObject({
      code: "gate_required",
    } satisfies Partial<BackendError>);
  });

  it("スキップ付きなら親に skip を記録して子を作り、config をコピーする", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    const { snapshot, nodeId } = await backend.createNode(SAMPLE_ROOT, {
      ...childInput,
      parentId: "0002",
      parentSkip: { reason: "兄弟と比べたい", triggerType: "next_child" },
    });
    expect(nodeId).toBe("0005");
    expect(node(snapshot, "0002").meta.skip).toMatchObject({ reason: "兄弟と比べたい", triggerType: "next_child", resolvedAt: null });
    expect(node(snapshot, "0002").meta.status).toBe("skipped");
    expect(node(snapshot, "0005").configRaw).toBe(node(snapshot, "0002").configRaw);
  });

  it("presentation でスキップした親は deferred になり、次の子ではゲートが出ない", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    const { snapshot } = await backend.createNode(SAMPLE_ROOT, {
      ...childInput,
      parentId: "0002",
      parentSkip: { reason: "発表前にまとめて書く", triggerType: "presentation" },
    });
    expect(node(snapshot, "0002").gate).toBe("deferred");
    await expect(backend.createNode(SAMPLE_ROOT, { ...childInput, slug: "second", parentId: "0002", parentSkip: null })).resolves.toBeTruthy();
  });
});

describe("モックの新しい出発点（親のない実験）", () => {
  it("選んだ実験の config をコピーし、その実験のゲートはかけない", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    const { snapshot, nodeId } = await backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: null, parentSkip: null, configFrom: "0002" });
    expect(node(snapshot, nodeId).meta.parent).toBeNull();
    expect(node(snapshot, nodeId).configRaw).toBe(node(snapshot, "0002").configRaw);
    expect(node(snapshot, "0002").meta.skip).toBeNull();
  });

  it("親があるとき・issue をコピー元にしたときは invalid_input", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await expect(
      backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: "0001", parentSkip: null, configFrom: "0002" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: null, parentSkip: null, configFrom: "0004" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("モックの deleteNode（子は消したノードの親につなぎ直す）", () => {
  it("途中の実験を消すと、その子は親の親につながる", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    const { nodeId } = await backend.createNode(SAMPLE_ROOT, {
      ...childInput,
      parentId: "0002",
      parentSkip: { reason: "あとで", triggerType: "next_child" },
    });
    const snapshot = await backend.deleteNode(SAMPLE_ROOT, "0002");
    expect(snapshot.nodes.some((n) => n.id === "0002")).toBe(false);
    expect(node(snapshot, nodeId).meta.parent).toBe("0001");
  });

  it("ルートを消すと、その子は親のないノードになる", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    const snapshot = await backend.deleteNode(SAMPLE_ROOT, "0001");
    for (const id of ["0002", "0003", "0004"]) expect(node(snapshot, id).meta.parent).toBeNull();
  });

  it("issue を消すと、そこから生やした実験は issue の親につながり、closes は外れる", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    const { nodeId } = await backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: "0004", parentSkip: null, closes: true });
    const snapshot = await backend.deleteNode(SAMPLE_ROOT, "0004");
    expect(node(snapshot, nodeId).meta.parent).toBe("0001");
    expect(node(snapshot, nodeId).meta.closes).toBe(false);
  });

  it("issue が issue や出発点の下に入るなら消さない（invalid_input）", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    // issue 0004 の下の実験 → その下の issue。実験を消すと issue が issue の下に入る
    const exp = await backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: "0004", parentSkip: null });
    await backend.createNode(SAMPLE_ROOT, { ...issueInput, slug: "nested", parentId: exp.nodeId });
    await expect(backend.deleteNode(SAMPLE_ROOT, exp.nodeId)).rejects.toMatchObject({ code: "invalid_input" });
    const start = await backend.createNode(SAMPLE_ROOT, { ...childInput, nodeType: "start", slug: "start", parentId: null, parentSkip: null, body: "新しいデータ" });
    const under = await backend.createNode(SAMPLE_ROOT, { ...childInput, slug: "under", parentId: start.nodeId, parentSkip: null });
    await backend.createNode(SAMPLE_ROOT, { ...issueInput, slug: "idea", parentId: under.nodeId });
    await expect(backend.deleteNode(SAMPLE_ROOT, under.nodeId)).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("無い id は not_found", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await expect(backend.deleteNode(SAMPLE_ROOT, "0099")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("モックの reconcile", () => {
  it("ズレと考察を書くと reviewed になり、負債が解消する", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await backend.createNode(SAMPLE_ROOT, { ...childInput, parentId: "0002", parentSkip: { reason: "後で", triggerType: "next_child" } });
    await backend.saveSection(SAMPLE_ROOT, "0002", "gap", "ほぼ予測どおり");
    const s = await backend.saveSection(SAMPLE_ROOT, "0002", "discussion", "リスト化で取りこぼしが減った");
    expect(node(s, "0002").meta.status).toBe("reviewed");
    expect(node(s, "0002").meta.skip?.resolvedAt).not.toBeNull();
    expect(node(s, "0002").gate).toBe("clear");
  });

  it("ロック済みの予測は保存できない", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await expect(backend.saveSection(SAMPLE_ROOT, "0001", "prediction", "書き換え")).rejects.toMatchObject({ code: "prediction_locked" });
  });

  it("読めない YAML は parse で拒否する", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await expect(backend.saveConfig(SAMPLE_ROOT, "0003", "model:\n  name: [qwen\n")).rejects.toMatchObject({ code: "parse" });
  });
});

describe("parseMiniYaml", () => {
  it("ブロックスカラーとフローの配列・マップを読む", () => {
    expect(parseMiniYaml("a:\n  t: |\n    x\n    y\n  s: [0, 1]\n  m: { type: next_child }\n")).toEqual({
      a: { t: "x\ny\n", s: [0, 1], m: { type: "next_child" } },
    });
  });

  it("値の中の「: 」はエラー", () => {
    expect(() => parseMiniYaml("a: b: c\n")).toThrow();
  });
});

describe("モックの宛先確認と通し番号", () => {
  it("開いているプロジェクトと違う root 宛ての保存は project_changed で何も書かない", async () => {
    const backend = createMockBackend();
    await backend.openProject(SAMPLE_ROOT);
    await expect(backend.saveSection("/somewhere/else", "0002", "gap", "x")).rejects.toMatchObject({
      code: "project_changed",
    });
    const after = await backend.getSnapshot();
    expect(after && node(after, "0002").sections.gap).toBe("");
  });

  it("新しいスナップショットほど revision が大きい", async () => {
    const backend = createMockBackend();
    const first = await backend.openProject(SAMPLE_ROOT);
    const second = await backend.saveSection(SAMPLE_ROOT, "0002", "gap", "ほぼ予測どおり");
    expect(second.revision).toBeGreaterThan(first.revision);
  });
});

describe("モックの issue", () => {
  it("サンプルの 0004 は open の issue として読む", async () => {
    const s = await createMockBackend().openProject(SAMPLE_ROOT);
    expect(node(s, "0004").meta).toMatchObject({ type: "issue", status: "open", closes: false, closeReason: null });
    expect(node(s, "0004").hasResults).toBe(false);
  });

  it("考察が空の実験の下にも、ゲートなしで issue を書ける（負債は増えない）", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    const { snapshot, nodeId } = await backend.createNode(root, { ...issueInput, parentId: "0002" });
    expect(node(snapshot, nodeId).meta).toMatchObject({ type: "issue", status: "open", parent: "0002" });
    expect(node(snapshot, nodeId).sections.question).toBe("例示を足したら複数化合物でも取りこぼさないか");
    expect(node(snapshot, nodeId).configRaw).toBeNull();
    expect(node(snapshot, "0002").meta.skip).toBeNull();
  });

  it("issue の下に issue は作れない", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    await expect(backend.createNode(root, { ...issueInput, parentId: "0004" })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("issue から実験を作るときは、issue の親の実験のゲートを見て、そこに skip を書く。config は親の実験からコピー", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    const { nodeId: issueId } = await backend.createNode(root, { ...issueInput, parentId: "0002" });
    await expect(backend.createNode(root, { ...childInput, parentId: issueId, parentSkip: null })).rejects.toMatchObject({
      code: "gate_required",
    });
    const { snapshot, nodeId } = await backend.createNode(root, {
      ...childInput,
      parentId: issueId,
      parentSkip: { reason: "issue を先に試す", triggerType: "next_child" },
      closes: true,
    });
    expect(node(snapshot, "0002").meta.skip?.reason).toBe("issue を先に試す");
    expect(node(snapshot, issueId).meta.skip).toBeNull();
    expect(node(snapshot, nodeId).configRaw).toBe(node(snapshot, "0002").configRaw);
    expect(node(snapshot, nodeId).meta.closes).toBe(true);
  });

  it("closes の実験が考察済みに「なったとき」issue を閉じ、開き直したあとは閉じ直さない", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    // 0001 は考察済みなので、0004（0001 の子の issue）から作る実験にはゲートが無い
    const { nodeId } = await backend.createNode(root, { ...childInput, parentId: "0004", closes: true, parentSkip: null });
    await window.__enoteMock?.addRun(nodeId, "seed0", { exact_match: 0.4 });
    let s = (await backend.getSnapshot()) as ProjectSnapshot;
    expect(node(s, "0004").meta.status).toBe("open");
    await backend.saveSection(root, nodeId, "gap", "外れた");
    s = await backend.saveSection(root, nodeId, "discussion", "IUPAC 名だけ弱いわけではなかった");
    expect(node(s, nodeId).meta.status).toBe("reviewed");
    expect(node(s, "0004").meta).toMatchObject({ status: "closed", closedBy: nodeId, closeReason: "completed" });

    s = await backend.updateNodeMeta(root, "0004", { issueState: { status: "open" } });
    expect(node(s, "0004").meta).toMatchObject({ status: "open", closedBy: null, closedAt: null, closeReason: null });
    s = await backend.saveSection(root, nodeId, "discussion", "IUPAC 名だけ弱いわけではなかった（追記）");
    expect(node(s, "0004").meta.status).toBe("open");
  });

  it("issue を手で見送りとして閉じられる。実験に issueState は使えない", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    const s = await backend.updateNodeMeta(root, "0004", { issueState: { status: "closed", reason: "not_planned" } });
    expect(node(s, "0004").meta).toMatchObject({ status: "closed", closeReason: "not_planned", closedBy: null });
    await expect(backend.updateNodeMeta(root, "0001", { issueState: { status: "open" } })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("親が issue でない実験に closes: true は付けられない", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    await expect(backend.updateNodeMeta(root, "0003", { closes: true })).rejects.toMatchObject({ code: "invalid_input" });
  });
});

const startInput: CreateNodeInput = {
  parentId: null,
  title: "新しいデータで測り直す",
  slug: "new-data",
  nodeType: "start",
  rationale: "",
  body: "データを v3 に替えたので、\nベースラインから測り直す。",
  parentSkip: null,
  closes: false,
  configFrom: null,
};

/** サンプルを開き、出発点を 1 つ作る。 */
async function withStart(extra: Partial<CreateNodeInput> = {}) {
  const backend = createMockBackend();
  const root = (await backend.openProject(SAMPLE_ROOT)).root;
  const { snapshot, nodeId } = await backend.createNode(root, { ...startInput, ...extra });
  return { backend, root, snapshot, startId: nodeId };
}

describe("モックの出発点（start）の作成", () => {
  it("親なし・なぜここから始めるかを「問い」に書き、status は start。判断理由・closes は書かない。config は雛形", async () => {
    const { snapshot, startId } = await withStart({ rationale: "無視される", closes: true });
    const start = node(snapshot, startId);
    expect(start.meta).toMatchObject({ type: "start", status: "start", parent: null, rationale: null, closes: false, skip: null });
    expect(start.sections).toEqual({
      question: "データを v3 に替えたので、\nベースラインから測り直す。",
      prediction: "",
      gap: "",
      discussion: "",
      conditions: "",
      extra: [],
    });
    expect(start.meta).toMatchObject({ rows: [...DEFAULT_ROWS], hidden: [], kinds: DEFAULT_KINDS });
    expect(start.runNotes).toBeNull();
    expect(start.configRaw).toBe(ROOT_CONFIG_SKELETON);
  });

  it("ゲート・予測ロック・結果を持たない（gate は clear、予測は open、hasResults は false）", async () => {
    const { snapshot, startId } = await withStart();
    expect(node(snapshot, startId)).toMatchObject({ gate: "clear", predictionState: "open", hasResults: false, runs: [] });
    expect(node(snapshot, startId).meta.predictionLockedAt).toBeNull();
  });

  it("空のプロジェクトでも作れ、config.template.yaml ができる", async () => {
    const backend = createMockBackend();
    await backend.openProject(FRESH_ROOT);
    const { snapshot, nodeId } = await backend.createNode(FRESH_ROOT, startInput);
    expect(nodeId).toBe("0001");
    expect(snapshot.templateExists).toBe(true);
  });

  it("親を指定したら invalid_input（出発点はルートだけ）", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    await expect(backend.createNode(root, { ...startInput, parentId: "0001" })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("なぜここから始めるかが空なら invalid_input", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    await expect(backend.createNode(root, { ...startInput, body: " \n " })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("parentSkip は無視する（どこにも skip を書かない）", async () => {
    const { snapshot } = await withStart({ parentSkip: { reason: "x", triggerType: "next_child" } });
    expect(snapshot.nodes.filter((n) => n.meta.skip !== null)).toEqual([]);
  });

  it("configFrom：実験か出発点からコピーする。コピー元のゲートは見ない", async () => {
    const fromExperiment = await withStart({ configFrom: "0002" });
    expect(node(fromExperiment.snapshot, fromExperiment.startId).configRaw).toBe(node(fromExperiment.snapshot, "0002").configRaw);
    expect(node(fromExperiment.snapshot, "0002").meta.skip).toBeNull();

    const { backend, root, startId } = fromExperiment;
    await backend.saveConfig(root, startId, "model:\n  name: other\n");
    const { snapshot, nodeId } = await backend.createNode(root, { ...startInput, slug: "again", configFrom: startId });
    expect(node(snapshot, nodeId).configRaw).toBe("model:\n  name: other\n");
  });

  it("configFrom：issue は invalid_input、無い id は not_found", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    await expect(backend.createNode(root, { ...startInput, configFrom: "0004" })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.createNode(root, { ...startInput, configFrom: "0099" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("従来どおり親なしの実験も API では作れ、出発点の config をコピー元にできる", async () => {
    const { backend, root, startId } = await withStart();
    await backend.saveConfig(root, startId, "model:\n  name: other\n");
    const { snapshot, nodeId } = await backend.createNode(root, { ...childInput, parentId: null, parentSkip: null, configFrom: startId });
    expect(node(snapshot, nodeId).meta).toMatchObject({ type: "experiment", parent: null, status: "draft" });
    expect(node(snapshot, nodeId).configRaw).toBe("model:\n  name: other\n");
  });
});

describe("モックの出発点の下", () => {
  it("最初の実験にはゲートが無く、config は出発点からコピーする（parentSkip も書かない）", async () => {
    const { backend, root, startId } = await withStart();
    await backend.saveConfig(root, startId, "model:\n  name: v3\n");
    const { snapshot, nodeId } = await backend.createNode(root, {
      ...childInput,
      parentId: startId,
      parentSkip: { reason: "x", triggerType: "next_child" },
    });
    expect(node(snapshot, nodeId).meta).toMatchObject({ type: "experiment", parent: startId, status: "draft", closes: false });
    expect(node(snapshot, nodeId).configRaw).toBe("model:\n  name: v3\n");
    expect(node(snapshot, startId).meta.skip).toBeNull();
    expect(node(snapshot, startId).meta.status).toBe("start");
  });

  it("その実験の子には、ふつうどおりその実験のゲートがかかる", async () => {
    const { backend, root, startId } = await withStart();
    const { nodeId: first } = await backend.createNode(root, { ...childInput, parentId: startId, parentSkip: null });
    await expect(backend.createNode(root, { ...childInput, slug: "second", parentId: first, parentSkip: null })).rejects.toMatchObject({
      code: "gate_required",
    });
  });

  it("issue は作れない（invalid_input）", async () => {
    const { backend, root, startId } = await withStart();
    await expect(backend.createNode(root, { ...issueInput, parentId: startId })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("出発点の下に出発点は作れない（invalid_input）", async () => {
    const { backend, root, startId } = await withStart();
    await expect(backend.createNode(root, { ...startInput, slug: "nested", parentId: startId })).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("モックの出発点の編集と reconcile", () => {
  it("runs/ に結果が置かれても読まない（予測ロック・ステータスの自動判定が無い）", async () => {
    const { backend, startId } = await withStart();
    await window.__enoteMock?.addRun(startId, "seed0", { exact_match: 0.4 });
    const s = (await backend.getSnapshot()) as ProjectSnapshot;
    expect(node(s, startId)).toMatchObject({ hasResults: false, runs: [], gate: "clear", predictionState: "open" });
    expect(node(s, startId).meta).toMatchObject({ status: "start", predictionLockedAt: null, predictionHash: null });
  });

  it("本文は「問い」（なぜここから始めるか）だけ保存できる", async () => {
    const { backend, root, startId } = await withStart();
    const s = await backend.saveSection(root, startId, "question", "書き直した理由");
    expect(node(s, startId).sections.question).toBe("書き直した理由");
    for (const section of ["prediction", "gap", "discussion"] as const) {
      await expect(backend.saveSection(root, startId, section, "x")).rejects.toMatchObject({ code: "invalid_input" });
    }
  });

  it("メタはタイトルだけ変えられる。ほかの項目は invalid_input", async () => {
    const { backend, root, startId } = await withStart();
    const s = await backend.updateNodeMeta(root, startId, { title: "別の名前" });
    expect(node(s, startId).meta.title).toBe("別の名前");
    const rejected = [
      { rationale: "x" },
      { diffOverrideReason: "x" },
      { status: "planned" as const },
      { closes: false },
      { issueState: { status: "open" as const } },
    ];
    for (const patch of rejected) {
      await expect(backend.updateNodeMeta(root, startId, patch)).rejects.toMatchObject({ code: "invalid_input" });
    }
  });

  it("config.yaml は保存できる。結果のサマリは invalid_input", async () => {
    const { backend, root, startId } = await withStart();
    const s = await backend.saveConfig(root, startId, "model:\n  name: v3\n");
    expect(node(s, startId).config).toEqual({ model: { name: "v3" } });
    await expect(backend.saveSummary(root, startId, "# まとめ")).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("issue も「問い」以外の欄・結果のサマリは保存できない（本物と同じ）", async () => {
    const backend = createMockBackend();
    const root = (await backend.openProject(SAMPLE_ROOT)).root;
    await expect(backend.saveSection(root, "0004", "discussion", "x")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSummary(root, "0004", "x")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(backend.saveSummary(root, "0002", "まとめ")).resolves.toBeTruthy();
  });
});

describe("モックの node.md の読み込み（出発点）", () => {
  it("type: start を出発点として読み、status は常に start", () => {
    const { meta } = parseNodeMd('---\nid: "0005"\ntitle: 出発\nparent: null\nstatus: draft\ntype: start\n---\n\n## 問い\nなぜ\n');
    expect(meta).toMatchObject({ id: "0005", type: "start", status: "start", parent: null });
  });
});
