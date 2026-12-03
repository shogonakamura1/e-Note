import { beforeEach, describe, expect, it } from "vitest";
import type { BackendError, ProjectSnapshot } from "../lib/types";
import { SAMPLE_ROOT } from "./fixtures";
import { createMockBackend } from "./mockBackend";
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
