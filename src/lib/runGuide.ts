/**
 * 「実行のしかた」：自分の実験コードをこのノードにつなぐための、コピーして使う文面を作る。純粋関数のみ。
 *
 * - シェルのコマンド例：seed ごとに config.yaml を渡し、runs/seed<N>/ に結果を書かせる
 * - Python の雛形：config.yaml を読み、metrics.json を `{"metrics": {...}}` の形で書く
 * - Claude Code への頼み方：EXPERIMENTS.md のルールに従って結果を置かせる
 *
 * パスはプロジェクトの絶対パスで出す（実験コードは別のフォルダで動かすことが多いため）。
 */
import type { JsonValue } from "./types";

export interface RunGuideInput {
  /** プロジェクトフォルダの絶対パス。 */
  root: string;
  /** nodes/ 直下のフォルダ名。 */
  dirName: string;
  /** このノードの config.yaml（パース済み）。 */
  config: JsonValue | null;
  /** 読み方の例に使うキーの候補（config.template.yaml の required）。最初に config にあるものを使う。 */
  exampleKeys: readonly string[];
  /** このプロジェクトで既に記録している指標名。無ければ config の eval.metric、それも無ければ score。 */
  knownMetricNames: readonly string[];
}

export interface RunGuide {
  /** ノードフォルダの絶対パス。 */
  nodeDir: string;
  seeds: string[];
  command: string;
  python: string;
  claudePrompt: string;
}

const DEFAULT_SEEDS = ["0", "1", "2"];
const MAX_SEEDS = 20;
/** シェルの変数にもフォルダ名にもそのまま使える seed。 */
const SAFE_SEED = /^[A-Za-z0-9_-]{1,32}$/;
const PY_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** 変数名にすると構文エラーになる語（Python 3 の予約語）と、雛形の中で使っている名前。 */
const PY_RESERVED = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del",
  "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal",
  "not", "or", "pass", "raise", "return", "try", "while", "with", "yield",
  "args", "config", "f", "json", "metrics", "out", "parser", "pathlib", "yaml",
]);
const FALLBACK_METRIC = "score";

/** POSIX シェルの単一引用符で囲む（中の ' は '\'' にする）。 */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function isObject(value: JsonValue | null | undefined): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function lookup(config: JsonValue | null, dotted: string): JsonValue | undefined {
  let current: JsonValue | null | undefined = config;
  for (const part of dotted.split(".")) {
    if (!isObject(current)) return undefined;
    current = current[part];
  }
  return current ?? undefined;
}

function seedsFrom(config: JsonValue | null): string[] {
  const raw = lookup(config, "run.seeds");
  if (!Array.isArray(raw)) return DEFAULT_SEEDS;
  const safe = raw
    .filter((v): v is string | number => typeof v === "string" || typeof v === "number")
    .map(String)
    .filter((v) => SAFE_SEED.test(v));
  // 同じ seed が 2 回あると、同じ runs/seed<N>/ に上書きしてしまう
  const seeds = [...new Set(safe)].slice(0, MAX_SEEDS);
  return seeds.length > 0 ? seeds : DEFAULT_SEEDS;
}

const INTEGER = /^-?[0-9]+$/;

/** argparse の --seed の受け方。seed がすべて整数なら int、名前の seed が混ざるなら str。 */
function seedArgument(seeds: readonly string[]): string {
  const first = seeds[0] ?? "0";
  return seeds.every((s) => INTEGER.test(s))
    ? 'parser.add_argument("--seed", type=int, default=0)'
    : `parser.add_argument("--seed", type=str, default=${JSON.stringify(first)})`;
}

/** 頼み方の文面に埋め込むパス。改行などの制御文字は「?」にする（パスの続きが別の指示として読まれないように）。 */
function promptSafe(value: string): string {
  return value.replace(/\p{Cc}/gu, "?");
}

function metricNamesFor(input: RunGuideInput): string[] {
  if (input.knownMetricNames.length > 0) return [...input.knownMetricNames];
  const fromConfig = lookup(input.config, "eval.metric");
  return typeof fromConfig === "string" && fromConfig.trim() !== "" ? [fromConfig.trim()] : [FALLBACK_METRIC];
}

/** 例に使うキー：最初の、config にあって値がスカラー（オブジェクト・配列でない）のもの。 */
function exampleKeyFor(input: RunGuideInput): string | null {
  return (
    input.exampleKeys.find((key) => {
      const value = lookup(input.config, key);
      return value !== undefined && !isObject(value) && !Array.isArray(value);
    }) ?? null
  );
}

function readLine(key: string | null): string {
  if (key === null) return '# 例: value = config["model"]["name"]  設定はコードに直書きせず config から読む';
  const parts = key.split(".");
  const last = parts[parts.length - 1] ?? "value";
  const name = PY_IDENTIFIER.test(last) && !PY_RESERVED.has(last) ? last : "value";
  const access = parts.map((p) => `[${JSON.stringify(p)}]`).join("");
  return `${name} = config${access}  # 設定はコードに直書きせず config から読む`;
}

function buildCommand(nodeDir: string, seeds: readonly string[]): string {
  return [
    `NODE=${shellQuote(nodeDir)}`,
    `for seed in ${seeds.join(" ")}; do`,
    `  python run.py --config "$NODE/config.yaml" --seed "$seed" --out "$NODE/runs/seed$seed"`,
    "done",
  ].join("\n");
}

function buildPython(metricNames: readonly string[], exampleKey: string | null, seeds: readonly string[]): string {
  const metricLines = metricNames.map((name) => `    ${JSON.stringify(name)}: 0.0,  # 計算した値に置き換える（数値だけ）`);
  return [
    "import argparse",
    "import json",
    "import pathlib",
    "",
    "import yaml  # pip install pyyaml",
    "",
    "parser = argparse.ArgumentParser()",
    'parser.add_argument("--config", required=True)',
    seedArgument(seeds),
    'parser.add_argument("--out", required=True)',
    "args = parser.parse_args()",
    "",
    'with open(args.config, encoding="utf-8") as f:',
    "    config = yaml.safe_load(f)",
    readLine(exampleKey),
    "",
    "# --- ここで実験を回す（乱数の seed は args.seed を使う） ---",
    "",
    "metrics = {",
    ...metricLines,
    "}",
    "",
    "out = pathlib.Path(args.out)",
    '(out / "outputs").mkdir(parents=True, exist_ok=True)  # 生成物は outputs/ へ（任意）',
    'with open(out / "metrics.json", "w", encoding="utf-8") as f:',
    '    json.dump({"metrics": metrics}, f, ensure_ascii=False, indent=2)',
  ].join("\n");
}

function buildClaudePrompt(root: string, nodeDir: string, seeds: readonly string[]): string {
  const safeRoot = promptSafe(root);
  const safeDir = promptSafe(nodeDir);
  return [
    `${safeRoot}/EXPERIMENTS.md を読んで、そのルールに従ってください。`,
    `${safeDir}/config.yaml の設定で実験を実行し、結果を ${safeDir}/runs/ に置いてください（seed は ${seeds.join(", ")}）。`,
    "config.yaml を変える必要があれば、実行する前に私に確認してください。node.md は編集しないでください。",
  ].join("\n");
}

export function buildRunGuide(input: RunGuideInput): RunGuide {
  const root = input.root.replace(/\/+$/, "");
  const nodeDir = `${root}/nodes/${input.dirName}`;
  const seeds = seedsFrom(input.config);
  return {
    nodeDir,
    seeds,
    command: buildCommand(nodeDir, seeds),
    python: buildPython(metricNamesFor(input), exampleKeyFor(input), seeds),
    claudePrompt: buildClaudePrompt(root, nodeDir, seeds),
  };
}
