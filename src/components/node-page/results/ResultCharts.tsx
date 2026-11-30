/**
 * 結果の図（指標ごとの帯の図）。runs の表の下に、表と同じ値を図で並べる。
 * 比較相手（いちばん近い祖先の実験）に結果があれば、その行を灰色で上に置く。
 */
import { useId, useMemo } from "react";
import { buildStripCharts } from "../../../lib/resultChart";
import type { RunData } from "../../../lib/types";
import { ResultStrip } from "../../charts/ResultStrip";

export interface ResultChartsProps {
  nodeId: string;
  runs: readonly RunData[];
  base: { id: string; runs: readonly RunData[] } | null;
}

export function ResultCharts({ nodeId, runs, base }: ResultChartsProps) {
  const uid = useId();
  const charts = useMemo(() => buildStripCharts(runs, nodeId, base), [runs, nodeId, base]);
  if (charts.length === 0) return null;
  return (
    <figure className="result-charts" aria-label="結果の図">
      <figcaption className="result-charts__caption">
        <span>図：点が run ごとの値、縦線が平均、横線が ± std</span>
        {base ? <span className="result-charts__legend">灰色は比較相手 {base.id}</span> : null}
      </figcaption>
      {charts.map((chart) => (
        <section key={chart.metric} className="result-charts__item" aria-labelledby={`${uid}-${chart.metric}`}>
          <h4 className="result-charts__metric" id={`${uid}-${chart.metric}`}>
            {chart.metric}
          </h4>
          <ResultStrip chart={chart} variant="full" />
        </section>
      ))}
    </figure>
  );
}
