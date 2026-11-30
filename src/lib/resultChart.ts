/**
 * 結果をまとめた図（run ごとの点・平均・± std を、比較相手と並べる帯の図）の組み立て。純粋関数のみ。
 *
 * - 指標ごとに 1 枚（軸は 1 つ。違う指標を同じ軸に載せない）
 * - 行は「比較相手（いちばん近い祖先の実験）」→「このノード」の順。比較相手にその指標が無ければこのノードだけ
 * - 軸は切りのよい目盛りまで広げる。すべての点と平均 ± std が軸の中に入る
 */
import { summarizeRuns } from "./stats";
import type { RunData } from "./types";

export interface StripPoint {
  run: string;
  value: number;
}

export interface StripRow {
  nodeId: string;
  role: "base" | "self";
  points: StripPoint[];
  mean: number | null;
  /** 不偏標準偏差。値が 2 つ未満なら null。 */
  std: number | null;
  count: number;
}

export interface StripChart {
  metric: string;
  rows: StripRow[];
  domain: readonly [number, number];
  ticks: number[];
  /** 目盛りの文字。刻みの桁まで出す（範囲が狭くても目盛りどうしが同じ文字にならない）。 */
  tickLabels: string[];
}

export interface Scale {
  domain: readonly [number, number];
  ticks: number[];
  labels: string[];
}

const TARGET_TICKS = 4;

interface Step {
  step: number;
  /** 目盛りの文字に出す小数の桁数。 */
  decimals: number;
}

/** 切りのよい刻み（1・2・2.5・5 × 10 のべき）と、その刻みを表すのに要る小数の桁数。 */
function niceStep(rough: number): Step {
  const exponent = Math.floor(Math.log10(rough));
  const fraction = rough / 10 ** exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  const exp = nice === 10 ? exponent + 1 : exponent;
  const mantissa = nice === 10 ? 1 : nice;
  return { step: mantissa * 10 ** exp, decimals: Math.max(0, -exp) + (mantissa === 2.5 ? 1 : 0) };
}

/** 刻みの桁で丸める（0.1 + 0.2 のような誤差を出さない）。 */
function roundTo(value: number, decimals: number): number {
  return Number(value.toFixed(Math.min(100, decimals + 1)));
}

/** min〜max を含む、切りのよい目盛りの軸。幅が 0 なら値のまわりに少し広げる。 */
export function niceScale(min: number, max: number): Scale {
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (hi - lo === 0) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1;
    lo -= pad;
    hi += pad;
  }
  const { step, decimals } = niceStep((hi - lo) / TARGET_TICKS);
  // 割り算の誤差（0.3 / 0.1 = 2.999…）で 1 目盛り外へ広がらないよう、わずかに内側へ寄せてから切り上げ・切り捨てる
  const eps = 1e-9;
  const start = roundTo(Math.floor(lo / step + eps) * step, decimals);
  const end = roundTo(Math.ceil(hi / step - eps) * step, decimals);
  const ticks: number[] = [];
  for (let i = 0; start + i * step <= end + step / 2; i += 1) ticks.push(roundTo(start + i * step, decimals));
  return { domain: [start, end], ticks, labels: ticks.map((t) => t.toFixed(Math.min(100, decimals))) };
}

/** 値を 0〜width の横位置に。 */
export function toX(value: number, domain: readonly [number, number], width: number): number {
  const [lo, hi] = domain;
  return hi === lo ? width / 2 : ((value - lo) / (hi - lo)) * width;
}

/**
 * 点の上下のずらし。前の点と `minGap` より近い（重なる）点だけ、上・下・もっと上…と `step` ずつずらす。
 * 重ならない点は線の上に置く（ずらすと揃っていないように見えるため）。
 * ずらす幅は `maxOffset` まで。それより多く重なるときは、上下の段を繰り返す（隣の行にはみ出さない）。
 */
export function overlapOffsets(xs: readonly number[], minGap: number, step: number, maxOffset: number): number[] {
  const levels = Math.max(0, Math.floor(maxOffset / step));
  return xs.map((x, i) => {
    const touching = xs.slice(0, i).filter((prev) => Math.abs(prev - x) < minGap).length;
    if (touching === 0 || levels === 0) return 0;
    const level = ((Math.ceil(touching / 2) - 1) % levels) + 1;
    return (touching % 2 === 1 ? -1 : 1) * level * step;
  });
}

function rowFor(nodeId: string, role: StripRow["role"], runs: readonly RunData[], metric: string): StripRow | null {
  const table = summarizeRuns(runs);
  const summary = table.summaries.find((s) => s.name === metric);
  if (summary === undefined || summary.mean === null) return null;
  const points = table.rows.flatMap((row) => {
    const value = row.values[metric];
    return value === null || value === undefined ? [] : [{ run: row.run, value }];
  });
  return { nodeId, role, points, mean: summary.mean, std: summary.std, count: summary.count };
}

function extent(rows: readonly StripRow[]): [number, number] {
  const values = rows.flatMap((row) => {
    const spread = row.mean !== null && row.std !== null ? [row.mean - row.std, row.mean + row.std] : [];
    return [...row.points.map((p) => p.value), ...spread];
  });
  return [Math.min(...values), Math.max(...values)];
}

/**
 * `onlyMetric` を渡すとその指標だけ作る（カードの小さな図用）。
 * 軸が数として表せない指標（± std が無限大に溢れるなど）は図にしない（値は表にある）。
 */
export function buildStripCharts(
  runs: readonly RunData[],
  selfId: string,
  base: { id: string; runs: readonly RunData[] } | null,
  onlyMetric?: string,
): StripChart[] {
  const metrics = summarizeRuns(runs).metricNames.filter((m) => onlyMetric === undefined || m === onlyMetric);
  return metrics.flatMap((metric) => {
    const self = rowFor(selfId, "self", runs, metric);
    if (self === null) return [];
    const parent = base === null ? null : rowFor(base.id, "base", base.runs, metric);
    const rows = parent === null ? [self] : [parent, self];
    const [lo, hi] = extent(rows);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(hi - lo)) return [];
    const scale = niceScale(lo, hi);
    if (!scale.ticks.every(Number.isFinite)) return [];
    return [{ metric, rows, domain: scale.domain, ticks: scale.ticks, tickLabels: scale.labels }];
  });
}
