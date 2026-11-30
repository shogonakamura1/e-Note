/**
 * 結果をまとめた図（帯の図）。指標ごとに、比較相手とこのノードを横に並べた行で、
 * 点＝run ごとの値、縦線＝平均、横線＝± std を描く。組み立ては src/lib/resultChart.ts。
 *
 * - 強調の形：このノードはインクの色、比較相手は灰色。行の名前を書くので色だけに頼らない
 * - 軸は指標ごとに 1 つ（違う指標を同じ軸に載せない）。表（runs の表）が同じ値を持つので、図は補助
 * - full：ノードのページ用（目盛り・行の名前・点ごとのツールチップ）。mini：カード用（目盛りなし・飾り）
 */
import { formatMetric } from "../../lib/stats";
import { overlapOffsets, toX, type StripChart, type StripRow } from "../../lib/resultChart";

export interface ResultStripProps {
  chart: StripChart;
  variant: "full" | "mini";
}

interface Layout {
  width: number;
  labelWidth: number;
  rowHeight: number;
  top: number;
  axisHeight: number;
  dotR: number;
  tickHalf: number;
}

const LAYOUTS: Record<ResultStripProps["variant"], Layout> = {
  full: { width: 560, labelWidth: 112, rowHeight: 30, top: 6, axisHeight: 22, dotR: 4, tickHalf: 8 },
  mini: { width: 258, labelWidth: 44, rowHeight: 13, top: 3, axisHeight: 0, dotR: 3.5, tickHalf: 5 },
};

const PLOT_RIGHT_PAD = 10;

/** 行の名前の id は 6 文字まで（ノードの id はふつう 4 桁。長いものは省いて欄からはみ出さない）。 */
function shortId(id: string): string {
  return id.length > 6 ? `${id.slice(0, 5)}…` : id;
}

function rowLabel(row: StripRow, variant: ResultStripProps["variant"]): string {
  if (variant === "mini") return row.role === "base" ? "比較" : "この実験";
  return row.role === "base" ? `${shortId(row.nodeId)}（比較）` : `${shortId(row.nodeId)}（この実験）`;
}

function describe(chart: StripChart): string {
  const rows = chart.rows.map((row) => {
    const mean = row.mean === null ? "—" : formatMetric(row.mean);
    const std = row.std === null ? "" : ` ± ${formatMetric(row.std)}`;
    return `${row.nodeId} 平均 ${mean}${std}（n=${row.count}）`;
  });
  return `${chart.metric}：${rows.join("、")}`;
}

interface RowProps {
  row: StripRow;
  index: number;
  chart: StripChart;
  layout: Layout;
  variant: ResultStripProps["variant"];
}

function Row({ row, index, chart, layout, variant }: RowProps) {
  const plotWidth = layout.width - layout.labelWidth - PLOT_RIGHT_PAD;
  const x = (v: number) => layout.labelWidth + toX(v, chart.domain, plotWidth);
  const y = layout.top + layout.rowHeight * index + layout.rowHeight / 2;
  const cls = `result-strip__row result-strip__row--${row.role}`;
  // 重なる点だけ上下にずらす（同じ値の run が見えなくならないように）
  const offsets = overlapOffsets(
    row.points.map((p) => x(p.value)),
    layout.dotR * 2,
    variant === "mini" ? 2.5 : 5,
    layout.rowHeight / 2 - layout.dotR - 1,
  );
  return (
    <g className={cls}>
      <text className="result-strip__label" x={layout.labelWidth - 8} y={y} dominantBaseline="central" textAnchor="end">
        {rowLabel(row, variant)}
      </text>
      {row.mean !== null && row.std !== null ? (
        <g className="result-strip__spread">
          <line x1={x(row.mean - row.std)} x2={x(row.mean + row.std)} y1={y} y2={y} />
          <line x1={x(row.mean - row.std)} x2={x(row.mean - row.std)} y1={y - 3} y2={y + 3} />
          <line x1={x(row.mean + row.std)} x2={x(row.mean + row.std)} y1={y - 3} y2={y + 3} />
        </g>
      ) : null}
      {row.mean !== null ? (
        <line className="result-strip__mean" x1={x(row.mean)} x2={x(row.mean)} y1={y - layout.tickHalf} y2={y + layout.tickHalf} />
      ) : null}
      {row.points.map((p, i) => (
        <g key={p.run} className="result-strip__point">
          {variant === "full" ? <title>{`${row.nodeId} ${p.run}：${formatMetric(p.value)}`}</title> : null}
          {variant === "full" ? <circle className="result-strip__hit" cx={x(p.value)} cy={y + (offsets[i] ?? 0)} r={layout.dotR + 3} /> : null}
          <circle className="result-strip__dot" cx={x(p.value)} cy={y + (offsets[i] ?? 0)} r={layout.dotR} />
        </g>
      ))}
    </g>
  );
}

export function ResultStrip({ chart, variant }: ResultStripProps) {
  const layout = LAYOUTS[variant];
  const plotWidth = layout.width - layout.labelWidth - PLOT_RIGHT_PAD;
  const rowsHeight = layout.rowHeight * chart.rows.length;
  const height = layout.top + rowsHeight + layout.axisHeight;
  const axisY = layout.top + rowsHeight;
  return (
    <svg
      className={`result-strip result-strip--${variant}`}
      viewBox={`0 0 ${layout.width} ${height}`}
      width="100%"
      role={variant === "full" ? "img" : undefined}
      aria-label={variant === "full" ? describe(chart) : undefined}
      aria-hidden={variant === "mini" ? true : undefined}
      preserveAspectRatio="xMinYMin meet"
    >
      {variant === "full"
        ? chart.ticks.map((tick, i) => {
            const tx = layout.labelWidth + toX(tick, chart.domain, plotWidth);
            return (
              <g key={tick} className="result-strip__tick">
                <line x1={tx} x2={tx} y1={layout.top - 2} y2={axisY} />
                <text x={tx} y={axisY + 14} textAnchor="middle">
                  {chart.tickLabels[i] ?? formatMetric(tick)}
                </text>
              </g>
            );
          })
        : null}
      {chart.rows.map((row, i) => (
        <Row key={row.nodeId} row={row} index={i} chart={chart} layout={layout} variant={variant} />
      ))}
    </svg>
  );
}
