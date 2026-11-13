import { describe, expect, it } from "vitest";
import { buildExportMarkdown, demoteHeadings, suggestExportFileName } from "./exportMarkdown";
import {
  makeNode,
  makeRun,
  makeSampleSnapshot,
  makeSkip,
  makeSnapshot,
} from "./testFixtures";

const EXPORTED_AT = new Date(2026, 10, 13, 12, 34);

function lines(...rows: string[]): string {
  return `${rows.join("\n")}\n`;
}

describe("buildExportMarkdown (small project, full text)", () => {
  const root = makeNode({
    id: "0001",
    title: "ルート",
    meta: {
      status: "reviewed",
      createdAt: "2026-11-10T10:00:00+09:00",
      rationale: "始める",
      predictionLockedAt: "2026-11-10T12:00:00+09:00",
    },
    sections: { question: "Q1", prediction: "P1", gap: "G1", discussion: "D1" },
    config: { a: 1 },
    configRaw: "a: 1\n",
    summary: "S1",
    runs: [makeRun("seed0", { acc: 0.5 }), makeRun("seed1", { acc: 0.7 })],
    predictionState: "locked",
    gate: "clear",
  });
  const child = makeNode({
    id: "0002",
    title: "子",
    parent: "0001",
    meta: { status: "planned", createdAt: "2026-11-11T09:00:00+09:00" },
    sections: { question: "Q2", prediction: "P2" },
    config: { a: 2 },
  });
  const snapshot = makeSnapshot([root, child], { name: "demo" });

  it("renders path, sections, diff, results table and blanks explicitly", () => {
    const md = buildExportMarkdown(snapshot, "0002", { exportedAt: EXPORTED_AT });
    expect(md).toBe(
      lines(
        "# demo：子 までの判断過程",
        "",
        "書き出し: 2026-11-13 12:34 ／ 経路: 0001 → 0002",
        "",
        "## 0001 ルート",
        "",
        "- 状態: reviewed ／ 種別: experiment ／ 作成: 2026-11-10",
        "- なぜやったか: 始める",
        "",
        "### 問い",
        "Q1",
        "",
        "### 予測",
        "（予測ロック: 2026-11-10 12:00）",
        "P1",
        "",
        "### 条件（ルート）",
        "```yaml",
        "a: 1",
        "```",
        "",
        "### 結果",
        "| run | acc |",
        "|---|---:|",
        "| seed0 | 0.5 |",
        "| seed1 | 0.7 |",
        "| 平均 ± std | 0.6 ± 0.1414 |",
        "",
        "S1",
        "",
        "### 予測とのズレ",
        "G1",
        "",
        "### 考察",
        "D1",
        "",
        "## 0002 子",
        "",
        "- 状態: planned ／ 種別: experiment ／ 作成: 2026-11-11",
        "- なぜやったか: （未記入）",
        "",
        "### 問い",
        "Q2",
        "",
        "### 予測",
        "P2",
        "",
        "### 条件（親 0001 との差分）",
        "- 変更 `a`: 1 → 2",
        "",
        "### 結果",
        "（結果なし）",
        "",
        "### 予測とのズレ",
        "（未記入）",
        "",
        "### 考察",
        "（未記入）",
      ),
    );
  });

  it("exports only the root when the root is the target", () => {
    const md = buildExportMarkdown(snapshot, "0001", { exportedAt: EXPORTED_AT });
    expect(md).toContain("経路: 0001\n");
    expect(md).not.toContain("## 0002");
  });

  it("throws for an unknown target", () => {
    expect(() => buildExportMarkdown(snapshot, "9999")).toThrow();
  });

  it("does not mutate the snapshot", () => {
    const before = JSON.stringify(snapshot);
    buildExportMarkdown(snapshot, "0002", { exportedAt: EXPORTED_AT });
    expect(JSON.stringify(snapshot)).toBe(before);
  });
});

describe("buildExportMarkdown (sample project)", () => {
  const snapshot = makeSampleSnapshot();

  it("shows a long-text change as a fenced diff block", () => {
    const md = buildExportMarkdown(snapshot, "0002", { exportedAt: EXPORTED_AT });
    expect(md).toContain("### 条件（親 0001 との差分）");
    expect(md).toContain("- 変更 `prompt.template`:");
    expect(md).toContain("```diff");
    expect(md).toContain("-次の実験記録から化合物名を抽出してください。");
    expect(md).toContain("+次の実験記録から化合物名をすべて抽出し、JSONの配列で出力してください。");
    expect(md).toContain(" 記録: {record}");
    expect(md).not.toContain("対照チェック");
  });

  it("shows the results table with a mean plus-minus std row", () => {
    const md = buildExportMarkdown(snapshot, "0002", { exportedAt: EXPORTED_AT });
    expect(md).toContain("| run | exact_match | avg_tokens |");
    expect(md).toContain("| seed0 | 0.66 | 104 |");
    expect(md).toContain("| 平均 ± std | 0.68 ± 0.02828 | 107 ± 4.243 |");
  });

  it("marks env changes and prints the control check line without a reason", () => {
    const md = buildExportMarkdown(snapshot, "0003", { exportedAt: EXPORTED_AT });
    expect(md).toContain("- 変更 `generation.temperature`: 0.7 → 0.2");
    expect(md).toContain("- [env] 変更 `env.git_commit`: a1b2c3d → e4f5a6b");
    expect(md).toContain("- 対照チェック: 変更 2 キー（理由なし）");
    expect(md).toContain("経路: 0001 → 0003");
  });

  it("prints the override reason when one is given", () => {
    const nodes = snapshot.nodes.map((node) =>
      node.id === "0003"
        ? makeNode({
            id: "0003",
            title: node.meta.title,
            parent: "0001",
            config: node.config,
            meta: { diffOverrideReason: "同じ環境で再現したい" },
          })
        : node,
    );
    const md = buildExportMarkdown({ ...snapshot, nodes }, "0003", { exportedAt: EXPORTED_AT });
    expect(md).toContain("- 対照チェック: 変更 2 キー（理由: 同じ環境で再現したい）");
  });

  it("does not count ignored keys but still lists them", () => {
    const parent = makeNode({ id: "0001", config: { run: { seeds: [0] }, a: 1 } });
    const child = makeNode({ id: "0002", parent: "0001", config: { run: { seeds: [0, 1] }, a: 1 } });
    const md = buildExportMarkdown(makeSnapshot([parent, child]), "0002", {
      exportedAt: EXPORTED_AT,
    });
    expect(md).toContain("- 変更 `run.seeds`: [0] → [0, 1]（対照チェック対象外）");
    expect(md).not.toContain("対照チェック:");
  });

  it("describes added and removed keys", () => {
    const parent = makeNode({ id: "0001", config: { a: 1, b: 2 } });
    const child = makeNode({ id: "0002", parent: "0001", config: { a: 1, c: 3 } });
    const md = buildExportMarkdown(makeSnapshot([parent, child]), "0002", {
      exportedAt: EXPORTED_AT,
    });
    expect(md).toContain("- 追加 `c`: 3");
    expect(md).toContain("- 削除 `b`: 2");
  });

  it("writes a note instead of a diff for question nodes and marks them", () => {
    const md = buildExportMarkdown(snapshot, "0004", { exportedAt: EXPORTED_AT });
    expect(md).toContain("経路: 0001 → 0004");
    expect(md).toContain("種別: question");
    expect(md).toContain("疑問ノードに条件はありません");
  });

  it("makes every blank section explicit", () => {
    const md = buildExportMarkdown(snapshot, "0002", { exportedAt: EXPORTED_AT });
    const afterGap = md.split("### 予測とのズレ").pop() ?? "";
    expect(afterGap.trimStart().startsWith("（未記入）")).toBe(true);
  });
});

describe("buildExportMarkdown (prediction notes and skips)", () => {
  function exportWith(
    predictionState: "open" | "missing" | "late" | "tampered",
  ): string {
    const node = makeNode({ id: "0001", predictionState });
    return buildExportMarkdown(makeSnapshot([node]), "0001", { exportedAt: EXPORTED_AT });
  }

  it.each([
    ["missing", "（予測なしで結果が入った）"],
    ["late", "（後付け）"],
    ["tampered", "（ロック後に変更あり）"],
  ] as const)("annotates a %s prediction", (state, note) => {
    expect(exportWith(state)).toContain(`### 予測\n${note}\n（未記入）`);
  });

  it("adds no note for an open prediction", () => {
    expect(exportWith("open")).toContain("### 予測\n（未記入）");
  });

  it("shows an active skip with its reminder trigger, but not a resolved one", () => {
    const active = makeNode({
      id: "0001",
      meta: { skip: makeSkip({ reason: "データ待ち", triggerType: "next_child" }) },
    });
    const resolved = makeNode({
      id: "0002",
      parent: "0001",
      meta: { skip: makeSkip({ resolvedAt: "2026-11-13T00:00:00+09:00" }) },
    });
    const md = buildExportMarkdown(makeSnapshot([active, resolved]), "0002", {
      exportedAt: EXPORTED_AT,
    });
    expect(md).toContain("- 考察スキップ中: データ待ち（再通知: 次の子ノード作成時）");
    expect(md.match(/考察スキップ中/g)).toHaveLength(1);
  });

  it("maps the presentation trigger to its own wording", () => {
    const node = makeNode({
      id: "0001",
      meta: { skip: makeSkip({ triggerType: "presentation" }) },
    });
    const md = buildExportMarkdown(makeSnapshot([node]), "0001", { exportedAt: EXPORTED_AT });
    expect(md).toContain("（再通知: 発表準備（書き出し）のとき）");
  });
});

describe("buildExportMarkdown (runs table edge cases)", () => {
  function exportRuns(runs: ReturnType<typeof makeRun>[]): string {
    const node = makeNode({ id: "0001", runs });
    return buildExportMarkdown(makeSnapshot([node]), "0001", { exportedAt: EXPORTED_AT });
  }

  it("marks pending and error runs and omits std for a single value", () => {
    const md = exportRuns([
      makeRun("seed0", { acc: 0.5 }),
      makeRun("seed1", null),
      makeRun("seed2", null, "壊れた | JSON"),
    ]);
    expect(md).toContain("| seed1（結果待ち） | — |");
    expect(md).toContain("| seed2（エラー: 壊れた \\| JSON） | — |");
    expect(md).toContain("| 平均 ± std | 0.5 |");
  });

  it("writes the table for a root without a config as a note", () => {
    const md = exportRuns([]);
    expect(md).toContain("### 条件（ルート）\n（config.yaml なし）");
    expect(md).toContain("### 結果\n（結果なし）");
  });
});

describe("suggestExportFileName", () => {
  it("joins project name and the node folder name", () => {
    expect(suggestExportFileName(makeSampleSnapshot(), "0003")).toBe(
      "llm-prompt-study_0003-temp-low.md",
    );
  });

  it("falls back to the id and strips path separators", () => {
    const snapshot = makeSnapshot([makeNode({ id: "0001" })], { name: "a/b:c" });
    expect(suggestExportFileName(snapshot, "0001")).toBe("a-b-c_0001-node.md");
    expect(suggestExportFileName(snapshot, "9999")).toBe("a-b-c_9999.md");
  });
});

describe("demoteHeadings", () => {
  it("shifts the top heading to the requested level and keeps relative depth", () => {
    expect(demoteHeadings("# 結果サマリ\n\n本文\n\n## 詳細", 4)).toBe(
      "#### 結果サマリ\n\n本文\n\n##### 詳細",
    );
  });

  it("caps headings at level 6", () => {
    expect(demoteHeadings("# a\n## b\n### c\n#### d", 4)).toBe("#### a\n##### b\n###### c\n###### d");
  });

  it("leaves headings that are already deep enough", () => {
    expect(demoteHeadings("##### a", 4)).toBe("##### a");
  });

  it("does not touch # inside fenced code blocks", () => {
    const source = "# 見出し\n\n```bash\n# コメント\n```";
    expect(demoteHeadings(source, 4)).toBe("#### 見出し\n\n```bash\n# コメント\n```");
  });

  it("returns text without headings unchanged", () => {
    expect(demoteHeadings("exact_match 平均0.58", 4)).toBe("exact_match 平均0.58");
  });
});

describe("buildExportMarkdown with a summary that has its own headings", () => {
  it("embeds the summary below the 結果 heading without breaking the outline", () => {
    const node = makeNode({ id: "0001", summary: "# 結果サマリ\n\nexact_match 平均0.58" });
    const md = buildExportMarkdown(makeSnapshot([node]), "0001", { exportedAt: new Date(0) });
    expect(md).toContain("#### 結果サマリ");
    expect(md).not.toMatch(/^# 結果サマリ$/m);
  });
});

describe("buildExportMarkdown: 「条件」の親は画面（ツリー上の親）と揃える", () => {
  const config = { model: { name: "m" } };

  it("親が疑問ノードなら差分を取らず全文を出す", () => {
    const question = makeNode({ id: "0001", meta: { type: "question" } });
    const child = makeNode({ id: "0002", parent: "0001", config, configRaw: "model:\n  name: m\n" });
    const md = buildExportMarkdown(makeSnapshot([question, child]), "0002", { exportedAt: new Date(0) });
    expect(md).toContain("### 条件（親 0001 は疑問ノードのため全文）");
    expect(md).not.toContain("追加 `model.name`");
  });

  it("親子が循環しているノードは、画面と同じくルート扱いで全文を出す", () => {
    const a = makeNode({ id: "0001", parent: "0002", config, configRaw: "model:\n  name: m\n" });
    const b = makeNode({ id: "0002", parent: "0001", config, configRaw: "model:\n  name: m\n" });
    const md = buildExportMarkdown(makeSnapshot([a, b]), "0002", { exportedAt: new Date(0) });
    expect(md).toContain("### 条件（親 0001 が解決できないため全文）");
    expect(md).not.toContain("との差分");
  });
});
