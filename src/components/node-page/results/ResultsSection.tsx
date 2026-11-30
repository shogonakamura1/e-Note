/** 結果の境界線と、結果（印字紙：runs の表・summary.md・図）。結果がまだなら「実行のしかた」。 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import type { ExperimentNode } from "../../../lib/types";
import { formatDateTime } from "../../ui/format";
import { PageRow } from "../PageRow";
import { Figures } from "./Figures";
import { ResultCharts } from "./ResultCharts";
import { RunsTable } from "./RunsTable";
import { SummaryBlock } from "./SummaryBlock";

export interface ResultsSectionProps {
  node: ExperimentNode;
  /** 比較相手（いちばん近い祖先の実験）。runs の表に差の行を出す。 */
  base: ExperimentNode | null;
  onSaveSummary: (content: string) => Promise<void>;
  /** 結果がまだのときに出す「実行のしかた」。 */
  runGuide: ReactNode;
}

export interface ResultsBoundaryProps {
  node: ExperimentNode;
}

export function ResultsBoundary({ node }: ResultsBoundaryProps) {
  if (node.hasResults) {
    return (
      <div className="results-boundary is-arrived" role="separator" aria-label="ここから結果">
        <span className="results-boundary__text">
          結果を取り込んだ <time dateTime={node.meta.predictionLockedAt ?? undefined}>{formatDateTime(node.meta.predictionLockedAt)}</time>
          <span className="results-boundary__sub">　ここより上は結果を見る前に書いたこと</span>
        </span>
      </div>
    );
  }
  return (
    <div className="results-boundary is-waiting" role="separator" aria-label="結果はまだ">
      <span className="results-boundary__text">
        まだ結果はありません。<code>nodes/{node.dirName}/runs/&lt;run名&gt;/metrics.json</code> を置くと取り込まれます
      </span>
    </div>
  );
}

export function ResultsRow({ node, base, onSaveSummary, runGuide }: ResultsSectionProps) {
  const hasAnything = node.runs.length > 0 || node.summary !== null || node.figures.length > 0;
  const baseId = base !== null && base.hasResults ? base.id : null;
  const baseRunList = base?.runs;
  // 同じ比較相手なら同じものを渡す（表と図の集計を描くたびにやり直さない）
  const baseRuns = useMemo(
    () => (baseId !== null && baseRunList !== undefined ? { id: baseId, runs: baseRunList } : null),
    [baseId, baseRunList],
  );
  return (
    <PageRow label="結果" voice="slip" note={node.runs.length > 0 ? `run ${node.runs.length} 件` : null}>
      {node.runs.length > 0 ? (
        <div className="slip slip--runs">
          <div className="slip__caption">
            <span>runs/</span>
          </div>
          <RunsTable runs={node.runs} base={baseRuns} />
          <ResultCharts nodeId={node.id} runs={node.runs} base={baseRuns} />
        </div>
      ) : null}
      {hasAnything || node.hasResults ? <SummaryBlock summary={node.summary} onSave={onSaveSummary} /> : null}
      {node.figures.length > 0 ? (
        <div className="slip slip--figures">
          <div className="slip__caption">
            <span>figures/</span>
          </div>
          <Figures nodeId={node.id} figures={node.figures} />
        </div>
      ) : null}
      {!hasAnything ? (
        <p className="page-row__quiet">
          実験を回したら、run ごとに <code>{"{\"metrics\": {...}}"}</code> 形式の metrics.json を置いてください。図は figures/ に png で。
        </p>
      ) : null}
      {node.hasResults ? null : runGuide}
    </PageRow>
  );
}
