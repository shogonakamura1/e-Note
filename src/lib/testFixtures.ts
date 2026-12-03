/**
 * テスト用データの組み立てヘルパー。ロジック層・UI 層のテストで共有する。
 * 本番コードからは import しない。
 */
import {
  DEFAULT_KINDS,
  DEFAULT_ROWS,
  type ConfigTemplate,
  type ExperimentNode,
  type JsonValue,
  type NodeMeta,
  type NodeSections,
  type ProjectSnapshot,
  type RunData,
  type SkipInfo,
} from "./types";

export interface NodeSpec {
  id: string;
  title?: string;
  parent?: string | null;
  dirName?: string;
  meta?: Partial<NodeMeta>;
  sections?: Partial<NodeSections>;
  config?: JsonValue | null;
  configRaw?: string | null;
  configError?: string | null;
  summary?: string | null;
  runNotes?: string | null;
  runs?: RunData[];
  figures?: string[];
  predictionState?: ExperimentNode["predictionState"];
  gate?: ExperimentNode["gate"];
}

function emptySections(): NodeSections {
  return { question: "", prediction: "", gap: "", discussion: "", conditions: "", extra: [] };
}

/** 少ない記述で ExperimentNode を作る。`parent` と `title` は meta への近道。 */
export function makeNode(spec: NodeSpec): ExperimentNode {
  const runs = spec.runs ?? [];
  const meta: NodeMeta = {
    id: spec.id,
    title: spec.title ?? `ノード ${spec.id}`,
    parent: spec.parent ?? null,
    status: "draft",
    type: "experiment",
    createdAt: null,
    rationale: null,
    diffOverrideReason: null,
    predictionLockedAt: null,
    predictionHash: null,
    predictionLate: false,
    skip: null,
    closes: false,
    closedAt: null,
    closedBy: null,
    closeReason: null,
    rows: [...DEFAULT_ROWS],
    hidden: [],
    kinds: { ...DEFAULT_KINDS },
    ...spec.meta,
  };
  return {
    id: spec.id,
    dirName: spec.dirName ?? `${spec.id}-node`,
    meta,
    sections: { ...emptySections(), ...spec.sections },
    configRaw: spec.configRaw ?? null,
    config: spec.config ?? null,
    configError: spec.configError ?? null,
    summary: spec.summary ?? null,
    runNotes: spec.runNotes ?? null,
    runs,
    figures: spec.figures ?? [],
    hasResults: runs.some((run) => run.metrics !== null),
    predictionState: spec.predictionState ?? "open",
    gate: spec.gate ?? "required",
  };
}

/**
 * 出発点（type: start）。status は start、gate は clear（バックエンドがそう返す）。
 * `parent` は省略すると null（出発点は親を持たない）。規約違反を試すときだけ渡す。
 */
export function makeStartNode(spec: NodeSpec): ExperimentNode {
  return makeNode({
    gate: "clear",
    ...spec,
    meta: { status: "start", type: "start", ...spec.meta },
  });
}

export function makeRun(
  name: string,
  metrics: Record<string, number> | null,
  error: string | null = null,
): RunData {
  return { name, metrics, error, hasOutputs: false };
}

export function makeSkip(overrides: Partial<SkipInfo> = {}): SkipInfo {
  return {
    reason: "あとで書く",
    triggerType: "next_child",
    createdAt: "2026-11-12T10:00:00+09:00",
    resolvedAt: null,
    ...overrides,
  };
}

export const SAMPLE_TEMPLATE: ConfigTemplate = {
  required: ["model.name", "generation.temperature", "data.dataset", "eval.metric"],
  ignoreInDiff: ["run.seeds"],
  envKeys: ["env.git_commit", "env.libs"],
};

const PROMPT_BASE = "次の実験記録から化合物名を抽出してください。\n記録: {record}\n";
const PROMPT_JSON =
  "次の実験記録から化合物名をすべて抽出し、JSONの配列で出力してください。\n記録: {record}\n";

function sampleConfig(overrides: {
  temperature?: number;
  template?: string;
  gitCommit?: string;
}): JsonValue {
  return {
    model: { name: "qwen3-32b", quantization: "q4_k_m", context_length: 8192 },
    generation: {
      temperature: overrides.temperature ?? 0.7,
      top_p: 0.95,
      max_tokens: 512,
    },
    prompt: {
      system: "あなたは化学実験記録から化合物名を抽出するアシスタントです。",
      template: overrides.template ?? PROMPT_BASE,
    },
    data: { dataset: "sample-records-v2", split: "dev", n: 200 },
    eval: { metric: "exact_match" },
    run: { seeds: [0, 1] },
    env: {
      machine: "gpu-server-01",
      git_commit: overrides.gitCommit ?? "a1b2c3d",
      libs: "vllm==0.9.1",
    },
  };
}

/** samples/llm-prompt-study の 0001 / 0002 / 0003 の config と同じ内容。 */
export const SAMPLE_CONFIG_0001: JsonValue = sampleConfig({});
export const SAMPLE_CONFIG_0002: JsonValue = sampleConfig({ template: PROMPT_JSON });
export const SAMPLE_CONFIG_0003: JsonValue = sampleConfig({
  temperature: 0.2,
  gitCommit: "e4f5a6b",
});

/** samples/llm-prompt-study 相当の 4 ノード（0004 は question）。 */
export function makeSampleNodes(): ExperimentNode[] {
  return [
    makeNode({
      id: "0001",
      dirName: "0001-baseline",
      title: "ベースライン",
      meta: {
        status: "reviewed",
        createdAt: "2026-11-10T10:00:00+09:00",
        rationale: "まず現状の精度を測る",
        predictionLockedAt: "2026-11-10T12:00:00+09:00",
        predictionHash: "x",
      },
      sections: {
        question: "素のプロンプトで exact_match はどのくらいか。",
        prediction: "0.55 程度。",
        gap: "0.58 で概ね予測どおり。",
        discussion: "複数化合物の文で取りこぼしが多い。",
      },
      config: SAMPLE_CONFIG_0001,
      configRaw: "model:\n  name: qwen3-32b\n",
      summary: "# 結果サマリ\n\nexact_match 平均0.58",
      runs: [
        makeRun("seed0", { exact_match: 0.56, avg_tokens: 98 }),
        makeRun("seed1", { exact_match: 0.6, avg_tokens: 102 }),
      ],
      predictionState: "locked",
      gate: "clear",
    }),
    makeNode({
      id: "0002",
      dirName: "0002-list-format",
      title: "出力をJSONリストに強制",
      parent: "0001",
      meta: {
        status: "done",
        createdAt: "2026-11-11T09:00:00+09:00",
        rationale: "取りこぼしが複数化合物の文に集中していたので出力形式だけ変える",
        predictionLockedAt: "2026-11-11T13:00:00+09:00",
        predictionHash: "x",
      },
      sections: {
        question: "出力形式をJSONリストに強制すると取りこぼしは減るか。",
        prediction: "全体で0.65程度になる。",
      },
      config: SAMPLE_CONFIG_0002,
      summary: "exact_match 平均0.68",
      runs: [
        makeRun("seed0", { exact_match: 0.66, avg_tokens: 104 }),
        makeRun("seed1", { exact_match: 0.7, avg_tokens: 110 }),
      ],
      predictionState: "locked",
      gate: "required",
    }),
    makeNode({
      id: "0003",
      dirName: "0003-temp-low",
      title: "temperatureを下げる",
      parent: "0001",
      meta: {
        status: "planned",
        createdAt: "2026-11-12T10:00:00+09:00",
        rationale: "seed間のばらつきがサンプリング由来か確かめたい",
      },
      sections: {
        question: "temperatureを下げるとばらつきは小さくなるか。",
        prediction: "ばらつきは小さくなるが平均はほぼ変わらない。",
      },
      config: SAMPLE_CONFIG_0003,
    }),
    makeNode({
      id: "0004",
      dirName: "0004-q-iupac",
      title: "IUPAC名だけ極端に弱い？",
      parent: "0001",
      meta: {
        type: "issue",
        status: "open",
        createdAt: "2026-11-10T12:00:00+09:00",
        rationale: "ベースラインの誤答を見ていて気になった",
      },
      sections: {
        question:
          "IUPAC名で書かれた化合物だけ正解率が極端に低いのではないか。まだ確かめていない。",
      },
      gate: "clear",
    }),
  ];
}

export function makeSnapshot(
  nodes: readonly ExperimentNode[],
  overrides: Partial<ProjectSnapshot> = {},
): ProjectSnapshot {
  return {
    revision: 1,
    root: "/tmp/llm-prompt-study",
    name: "llm-prompt-study",
    template: SAMPLE_TEMPLATE,
    templateExists: true,
    nodes: [...nodes],
    issues: [],
    experimentsMd: "current",
    ...overrides,
  };
}

export function makeSampleSnapshot(): ProjectSnapshot {
  return makeSnapshot(makeSampleNodes());
}
