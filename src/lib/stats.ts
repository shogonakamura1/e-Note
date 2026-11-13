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
