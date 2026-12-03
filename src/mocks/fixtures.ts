/**
 * モックの初期データ。`samples/llm-prompt-study/` をそのまま読み込む（書き換えない）。
 * サンプルを直せばモックも追従する。
 */
import type {
  ConfigTemplate,
  JsonValue,
  NodeMeta,
  NodeSections,
  NodeStatus,
  NodeType,
  RunData,
  SkipInfo,
  SkipTriggerType,
} from "../lib/types";
import { parseMiniYaml } from "./miniYaml";

export interface MockNode {
  dirName: string;
  meta: NodeMeta;
  sections: NodeSections;
  configRaw: string | null;
  summary: string | null;
  runs: RunData[];
  figures: string[];
}

export const SAMPLE_NAME = "llm-prompt-study";
export const SAMPLE_ROOT = `/Users/demo/research/${SAMPLE_NAME}`;

const files = import.meta.glob("../../samples/llm-prompt-study/**/*", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const PREFIX = "../../samples/llm-prompt-study/";

function samplePath(rel: string): string | undefined {
  return files[PREFIX + rel];
}

const SECTION_HEADINGS: ReadonlyArray<readonly [string, keyof NodeSections]> = [
  ["## 問い", "question"],
  ["## 予測", "prediction"],
  ["## 予測とのズレ", "gap"],
  ["## 考察", "discussion"],
];

/** 前後の空行を除く（行の中身は変えない）。 */
export function trimBlankLines(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start += 1;
  while (end > start && lines[end - 1].trim() === "") end -= 1;
  return lines.slice(start, end).join("\n");
}

export function parseSections(body: string): NodeSections {
  const out: NodeSections = { question: "", prediction: "", gap: "", discussion: "" };
  const buckets: Partial<Record<keyof NodeSections, string[]>> = {};
  let current: keyof NodeSections | null = null;
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = SECTION_HEADINGS.find(([h]) => line.trimEnd() === h);
    if (heading) {
      current = buckets[heading[1]] ? null : heading[1];
      if (current) buckets[current] = [];
      continue;
    }
    if (current) buckets[current]?.push(line);
  }
  for (const [, key] of SECTION_HEADINGS) {
    out[key] = trimBlankLines((buckets[key] ?? []).join("\n"));
  }
  return out;
}

function str(value: JsonValue | undefined): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

function asId(value: JsonValue | undefined): string | null {
  const s = str(value);
  return s === null ? null : s.padStart(4, "0");
}

function parseSkip(value: JsonValue | undefined): SkipInfo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const trigger = value.trigger;
  const triggerType =
    trigger && typeof trigger === "object" && !Array.isArray(trigger) ? str(trigger.type) : null;
  return {
    reason: str(value.reason) ?? "",
    triggerType: (triggerType ?? "next_child") as SkipTriggerType,
    createdAt: str(value.created_at) ?? "",
    resolvedAt: str(value.resolved_at),
  };
}

function readNodeType(raw: string | null): NodeType {
  if (raw === "issue" || raw === "question") return "issue";
  return raw === "start" ? "start" : "experiment";
}

function readStatus(type: NodeType, raw: string | null): NodeStatus {
  if (type === "issue") return raw === "closed" ? "closed" : "open";
  if (type === "start") return "start";
  return (raw ?? "draft") as NodeStatus;
}

export function parseNodeMd(raw: string): { meta: NodeMeta; sections: NodeSections } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw.replace(/\r\n?/g, "\n"));
  if (!m) throw new Error("frontmatter がありません");
  const fm = parseMiniYaml(m[1]);
  if (!fm || typeof fm !== "object" || Array.isArray(fm)) throw new Error("frontmatter が読めません");
  // 旧名 question は issue として読む。issue の status は closed 以外を open として読む。出発点の status は常に start
  const type = readNodeType(str(fm.type));
  const status = readStatus(type, str(fm.status));
  const closeReason = str(fm.close_reason);
  const meta: NodeMeta = {
    id: asId(fm.id) ?? "0000",
    title: str(fm.title) ?? "",
    parent: asId(fm.parent),
    status,
    type,
    createdAt: str(fm.created_at),
    rationale: str(fm.rationale),
    diffOverrideReason: str(fm.diff_override_reason),
    predictionLockedAt: str(fm.prediction_locked_at),
    predictionHash: str(fm.prediction_hash),
    predictionLate: fm.prediction_late === true,
    skip: parseSkip(fm.skip),
    closes: fm.closes === true,
    closedAt: str(fm.closed_at),
    closedBy: asId(fm.closed_by),
    closeReason: closeReason === "completed" || closeReason === "not_planned" ? closeReason : null,
  };
  return { meta, sections: parseSections(m[2]) };
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

function loadRuns(dirName: string): RunData[] {
  const runNames = new Set<string>();
  const prefix = `${PREFIX}nodes/${dirName}/runs/`;
  for (const path of Object.keys(files)) {
    if (path.startsWith(prefix)) runNames.add(path.slice(prefix.length).split("/")[0]);
  }
  return [...runNames].sort(naturalCompare).map((name) => {
    const raw = samplePath(`nodes/${dirName}/runs/${name}/metrics.json`);
    const metrics = raw ? (JSON.parse(raw) as { metrics: Record<string, number> }).metrics : null;
    const hasOutputs = Object.keys(files).some((p) => p.startsWith(`${prefix}${name}/outputs/`));
    return { name, metrics, error: null, hasOutputs };
  });
}

export function loadSampleNodes(): MockNode[] {
  const dirs = new Set<string>();
  for (const path of Object.keys(files)) {
    const m = /^\.\.\/\.\.\/samples\/llm-prompt-study\/nodes\/([^/]+)\/node\.md$/.exec(path);
    if (m) dirs.add(m[1]);
  }
  return [...dirs].sort().map((dirName) => {
    const { meta, sections } = parseNodeMd(samplePath(`nodes/${dirName}/node.md`) ?? "");
    return {
      dirName,
      meta,
      sections,
      configRaw: samplePath(`nodes/${dirName}/config.yaml`) ?? null,
      summary: samplePath(`nodes/${dirName}/summary.md`) ?? null,
      runs: loadRuns(dirName),
      figures: [],
    };
  });
}

function stringList(value: JsonValue | undefined): string[] {
  return Array.isArray(value) ? value.map((v) => String(v)) : [];
}

export function loadSampleTemplate(): ConfigTemplate {
  const raw = samplePath("config.template.yaml");
  const parsed = raw ? parseMiniYaml(raw) : null;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { required: [], ignoreInDiff: [], envKeys: [] };
  }
  return {
    required: stringList(parsed.required),
    ignoreInDiff: stringList(parsed.ignore_in_diff),
    envKeys: stringList(parsed.env_keys),
  };
}

/** ルートを作るときの config.yaml の雛形（推奨カテゴリ）。 */
export const ROOT_CONFIG_SKELETON = `model:
  name:
generation:
  temperature:
prompt:
  template: |

data:
  dataset:
retrieval:
eval:
  metric:
run:
  seeds: [0]
env:
  git_commit:
`;

export const DEFAULT_TEMPLATE: ConfigTemplate = {
  required: ["model.name", "generation.temperature", "data.dataset", "eval.metric"],
  ignoreInDiff: ["run.seeds"],
  envKeys: ["env.git_commit", "env.libs"],
};
