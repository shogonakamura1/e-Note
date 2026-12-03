import { describe, expect, it } from "vitest";
import { diffConfigs } from "../../lib/configDiff";
import { makeNode, makeSkip } from "../../lib/testFixtures";
import type { ConfigTemplate } from "../../lib/types";
import { buildCardSummary } from "./cardSummary";

const template: ConfigTemplate = {
  required: ["model.name", "generation.temperature"],
  ignoreInDiff: ["run.seeds"],
  envKeys: ["env.git_commit"],
};

const parentConfig = {
  model: { name: "qwen3-32b" },
  generation: { temperature: 0.7, top_p: 0.95 },
  run: { seeds: [0, 1] },
  env: { git_commit: "a1b2c3d" },
};

describe("buildCardSummary: 条件", () => {
  it("子は親から変えたキーと値を出し、ignored は出さず、env は印を付ける", () => {
    const child = { ...parentConfig, generation: { temperature: 0.2, top_p: 0.95 }, run: { seeds: [0] }, env: { git_commit: "e4f5a6b" } };
    const node = makeNode({ id: "0003", parent: "0001", config: child });
    const s = buildCardSummary(node, diffConfigs(parentConfig, child, template), template);
    expect(s.conditions.mode).toBe("diff");
    expect(s.conditions.rows.map((r) => [r.key, r.text, r.keyClass])).toEqual([
      ["temperature", "0.7 → 0.2", "normal"],
      ["git_commit", "a1b2c3d → e4f5a6b", "env"],
    ]);
    expect(s.conditions.caution).toBe(true);
  });

  it("4 キー以上変えたら 3 行までにして、残りを数える。理由があれば注意しない", () => {
    const child = { model: { name: "m2" }, generation: { temperature: 0.1, top_p: 0.5 }, extra: 1, run: { seeds: [0, 1] }, env: { git_commit: "a1b2c3d" } };
    const node = makeNode({ id: "0002", parent: "0001", config: child, meta: { diffOverrideReason: "まとめて変える" } });
    const s = buildCardSummary(node, diffConfigs(parentConfig, child, template), template);
    expect(s.conditions.rows).toHaveLength(3);
    expect(s.conditions.more).toBe(1);
    expect(s.conditions.caution).toBe(false);
  });

  it("ルートは required のキーと値", () => {
    const node = makeNode({ id: "0001", config: parentConfig });
    const s = buildCardSummary(node, null, template);
    expect(s.conditions.mode).toBe("required");
    expect(s.conditions.rows.map((r) => [r.key, r.text])).toEqual([
      ["name", "qwen3-32b"],
      ["temperature", "0.7"],
    ]);
  });

  it("issue は条件を出さない", () => {
    const node = makeNode({ id: "0004", meta: { type: "issue", status: "open" } });
    expect(buildCardSummary(node, null, template).conditions.mode).toBe("none");
  });
});

describe("buildCardSummary: 結果と印", () => {
  it("最初の指標の平均 ± std と run 数", () => {
    const node = makeNode({
      id: "0002",
      runs: [
        { name: "seed0", metrics: { exact_match: 0.66, avg_tokens: 104 }, error: null, hasOutputs: false },
        { name: "seed1", metrics: { exact_match: 0.7, avg_tokens: 110 }, error: null, hasOutputs: false },
      ],
      meta: { predictionLockedAt: "2026-11-11T13:00:00+09:00" },
      predictionState: "locked",
    });
    const s = buildCardSummary({ ...node, hasResults: true }, null, template);
    expect(s.result).toEqual({ metric: "exact_match", value: "0.68 ± 0.02828", runs: 2 });
    expect(s.marks).toContainEqual({ kind: "locked", date: "2026-11-11T13:00:00+09:00" });
    expect(s.marks).toContainEqual({ kind: "reflection" });
  });

  it("考察負債があれば「考察まだ」は重ねて出さない", () => {
    const node = {
      ...makeNode({
        id: "0002",
        meta: { skip: makeSkip({ reason: "後で" }) },
        runs: [{ name: "seed0", metrics: { m: 1 }, error: null, hasOutputs: false }],
      }),
      hasResults: true,
    };
    const kinds = buildCardSummary(node, null, template).marks.map((m) => m.kind);
    expect(kinds).toContain("debt");
    expect(kinds).not.toContain("reflection");
  });

  it("結果が無ければ null、考察負債は印になる", () => {
    const node = makeNode({ id: "0003", meta: { skip: makeSkip({ reason: "後で" }) } });
    const s = buildCardSummary(node, null, template);
    expect(s.result).toBeNull();
    expect(s.marks).toContainEqual({ kind: "debt" });
    expect(s.marks).not.toContainEqual({ kind: "reflection" });
  });

  it("予測なしで結果が入ったら印になる", () => {
    const node = { ...makeNode({ id: "0005", predictionState: "missing" }), hasResults: true };
    expect(buildCardSummary(node, null, template).marks).toContainEqual({ kind: "missing" });
  });
});

describe("buildCardSummary: issue", () => {
  const issue = (meta: Parameters<typeof makeNode>[0]["meta"] = {}) =>
    makeNode({ id: "0006", parent: "0003", meta: { type: "issue", status: "open", ...meta } });
  const exp = (id: string, status: "draft" | "reviewed") => makeNode({ id, parent: "0006", meta: { status } });

  it("未解決の issue：生やした実験の数と、考察済みの数", () => {
    const s = buildCardSummary(issue(), null, template, { parent: null, children: [exp("0007", "reviewed"), exp("0008", "draft")] });
    expect(s.issue).toEqual({ state: "open", closedBy: null, spawned: { total: 2, reviewed: 1 } });
    expect(s.result).toBeNull();
    expect(s.marks).toEqual([]);
  });

  it("閉じた issue：解決（閉じた実験）か見送り", () => {
    expect(buildCardSummary(issue({ status: "closed", closeReason: "completed", closedBy: "0007" }), null, template).issue).toMatchObject({
      state: "completed",
      closedBy: "0007",
    });
    expect(buildCardSummary(issue({ status: "closed", closeReason: "not_planned" }), null, template).issue?.state).toBe("not_planned");
  });

  it("issue から生やした実験には「#0006 から」と closes が付く", () => {
    const child = makeNode({ id: "0007", parent: "0006", meta: { closes: true } });
    const s = buildCardSummary(child, null, template, { parent: issue(), children: [] });
    expect(s.fromIssue).toEqual({ id: "0006", closes: true });
  });

  it("親が実験なら fromIssue は無い", () => {
    const child = makeNode({ id: "0002", parent: "0001" });
    const s = buildCardSummary(child, null, template, { parent: makeNode({ id: "0001" }), children: [] });
    expect(s.fromIssue).toBeNull();
  });
});

describe("buildCardSummary: 出発点", () => {
  it("必須キーの条件・なぜここから始めるか・始めた実験の数を出し、結果と印は出さない", () => {
    const start = makeNode({
      id: "0005",
      meta: { type: "start", status: "start" },
      sections: { question: "新しいデータが届いた" },
      config: parentConfig,
    });
    const children = [
      makeNode({ id: "0006", parent: "0005", meta: { status: "reviewed" } }),
      makeNode({ id: "0007", parent: "0005" }),
    ];
    const s = buildCardSummary(start, null, template, { parent: null, children });
    expect(s.conditions.mode).toBe("required");
    expect(s.question).toBe("新しいデータが届いた");
    expect(s.start).toEqual({ experiments: { total: 2, reviewed: 1 } });
    expect(s.issue).toBeNull();
    expect(s.result).toBeNull();
    expect(s.marks).toEqual([]);
  });

  it("出発点でないノードでは start は null", () => {
    expect(buildCardSummary(makeNode({ id: "0001", config: parentConfig }), null, template).start).toBeNull();
  });
});

describe("buildCardSummary: ブロック", () => {
  it("条件の差分のブロックが無い実験は、条件の文章の先頭を出す（無ければ出さない）", () => {
    const withText = makeNode({ id: "0002", sections: { conditions: "\n正解データを部品に分けて\n表にして\n3 行目" }, meta: { kinds: { conditions: "none", results: "none" } } });
    expect(buildCardSummary(withText, null, template).conditions).toMatchObject({ mode: "text", text: "正解データを部品に分けて\n表にして" });
    const empty = makeNode({ id: "0003", meta: { kinds: { conditions: "none", results: "none" } } });
    expect(buildCardSummary(empty, null, template).conditions.mode).toBe("none");
  });

  it("数値の結果のブロックが無い実験は、結果の文章の先頭を出す", () => {
    const node = makeNode({ id: "0002", summary: "部品は 3 つ\n詳しくは…", meta: { kinds: { conditions: "none", results: "text" } } });
    const s = buildCardSummary(node, null, template);
    expect(s.result).toBeNull();
    expect(s.textResult).toBe("部品は 3 つ");
  });

  it("消した欄の設定（hidden）は見ない：問いはいつも出す", () => {
    const node = makeNode({ id: "0002", config: parentConfig, sections: { question: "問い" }, meta: { hidden: ["question", "conditions"] } });
    const s = buildCardSummary(node, null, template);
    expect(s.question).toBe("問い");
    expect(s.conditions.mode).toBe("required");
  });
});
