/** runs の指標を表にまとめる。純粋関数のみ。 */
import type { RunData } from "./types";

export interface MetricSummary {
  name: string;
  /** 値のある run が無ければ null。 */
  mean: number | null;
  /** 不偏標準偏差（n-1）。値が2つ未満なら null。 */
  std: number | null;
  count: number;
}

export interface RunRow {
  run: string;
  /** その run に無い指標は null。 */
  values: Record<string, number | null>;
  error: string | null;
  /** metrics.json がまだ無い。 */
  pending: boolean;
}

export interface RunsTable {
  /** 最初に現れた順。 */
  metricNames: string[];
  rows: RunRow[];
  summaries: MetricSummary[];
}

function summarizeMetric(name: string, values: number[]): MetricSummary {
  const count = values.length;
  if (count === 0) return { name, mean: null, std: null, count };
  const mean = values.reduce((sum, value) => sum + value, 0) / count;
  if (count < 2) return { name, mean, std: null, count };
  const squares = values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return { name, mean, std: Math.sqrt(squares / (count - 1)), count };
}

export function summarizeRuns(runs: readonly RunData[]): RunsTable {
  const metricNames: string[] = [];
  for (const run of runs) {
    for (const name of Object.keys(run.metrics ?? {})) {
      if (!metricNames.includes(name)) metricNames.push(name);
    }
  }
  const rows: RunRow[] = runs.map((run) => ({
    run: run.name,
    values: Object.fromEntries(
      metricNames.map((name) => [name, finiteOrNull(run.metrics?.[name])]),
    ),
    error: run.error,
    pending: run.metrics === null && run.error === null,
  }));
  const summaries = metricNames.map((name) =>
    summarizeMetric(
      name,
      rows.flatMap((row) => {
        const value = row.values[name];
        return value === null || value === undefined ? [] : [value];
      }),
    ),
  );
  return { metricNames, rows, summaries };
}

function finiteOrNull(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) ? value : null;
}

/** 表示用。整数はそのまま、小数は有効4桁程度に丸めて末尾の0を落とす。 */
export function formatMetric(value: number): string {
  if (!Number.isFinite(value) || Number.isInteger(value)) return String(value);
  if (Math.abs(value) >= 1000) return String(Number(value.toFixed(2)));
  return String(roundSignificant(value, 4));
}

/**
 * 10進の見た目どおりに有効桁で丸める（二進浮動小数の誤差で 0.000012345 が ...234 にならないよう、
 * 15桁に整えた仮数の文字列を四捨五入する）。
 */
function roundSignificant(value: number, digits: number): number {
  const [mantissa = "0", exponent = "0"] = Math.abs(value).toExponential(14).split("e");
  const all = mantissa.replace(".", "");
  const kept = Number.parseInt(all.slice(0, digits), 10);
  const rounded = (all[digits] ?? "0") >= "5" ? kept + 1 : kept;
  const result = Number(`${rounded}e${Number(exponent) - (digits - 1)}`);
  return value < 0 ? -result : result;
}

/** これより少ない run では、ばらつき（std）の見積もり自体がぶれる。表示の目安。 */
export const MIN_RUNS_FOR_VARIANCE = 3;

/** 値が 1 つでも届いた run の数（未着・壊れた run を除く）。 */
export function measuredRunCount(table: RunsTable): number {
  return table.rows.filter(
    (row) => !row.pending && row.error === null && Object.values(row.values).some((v) => v !== null),
  ).length;
}

export interface MetricComparison {
  name: string;
  /** 平均の差（このノード − 比較相手）。 */
  delta: number;
  /** 比べるばらつき：両者の std の大きい方。どちらにも std が無ければ null。 */
  noise: number | null;
  /** 差の大きさがばらつき以下（差があるとは言えない）。noise が null なら false。 */
  withinNoise: boolean;
}

/** 浮動小数の誤差（0.1 + 0.2 と 0.3 の差など）を差として出さないための相対許容。 */
const RELATIVE_EPSILON = 1e-9;

/**
 * 比較相手（いちばん近い祖先の実験）との平均の差。両方に平均がある指標だけを、このノードの指標の順に返す。
 * 判定は目安：差の大きさが「両者の std の大きい方」以下なら、seed のばらつきに埋もれているとみなす。
 */
export function compareToBase(current: RunsTable, base: RunsTable): MetricComparison[] {
  const baseByName = new Map(base.summaries.map((s) => [s.name, s]));
  return current.summaries.flatMap((summary) => {
    const other = baseByName.get(summary.name);
    if (summary.mean === null || other === undefined || other.mean === null) return [];
    const raw = summary.mean - other.mean;
    const scale = Math.max(Math.abs(summary.mean), Math.abs(other.mean));
    const delta = Math.abs(raw) <= scale * RELATIVE_EPSILON ? 0 : raw;
    const stds = [summary.std, other.std].filter((s): s is number => s !== null);
    const noise = stds.length === 0 ? null : Math.max(...stds);
    return [{ name: summary.name, delta, noise, withinNoise: noise !== null && Math.abs(delta) <= noise }];
  });
}

/** 差の表示用。正なら「+」、0 は「±0」。 */
export function formatSignedMetric(value: number): string {
  if (value === 0) return "±0";
  return value > 0 ? `+${formatMetric(value)}` : formatMetric(value);
}
