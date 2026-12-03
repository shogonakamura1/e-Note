/**
 * 結果の境界線と、結果（印字紙：runs の表・summary.md・図）。summary.md はいつでも書ける
 * （数値で測らない実験は、ここに文章で結果を書く。結果の欄の種類を「テキスト」にすると summary.md だけを出す）。
 * run-notes.md（Claude がまとめた実行の記録）があれば、いちばん下に畳んで出す。
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import type { ExperimentNode } from "../../../lib/types";
import { InertMarkdown } from "../../ui/InertMarkdown";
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
  /** runs＝数値の結果（表と図）と summary.md ／ text＝summary.md だけ。 */
  kind: "runs" | "text";
  /** 欄の操作（PageRow の tools）。 */
  tools?: ReactNode;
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
        まだ結果はありません。<code>nodes/{node.dirName}/runs/&lt;run名&gt;/metrics.json</code> を置くか、結果を文章で書くと取り込まれます
      </span>
    </div>
  );
}

function RunNotes({ text }: { text: string }) {
  return (
    <details className="run-notes">
      <summary className="run-notes__summary">実行の記録（Claude がまとめた）</summary>
      <div className="run-notes__body">
        <InertMarkdown>{text}</InertMarkdown>
      </div>
    </details>
  );
}

export function ResultsRow({ node, base, onSaveSummary, kind, tools }: ResultsSectionProps) {
  const baseId = base !== null && base.hasResults ? base.id : null;
  const baseRunList = base?.runs;
  // 同じ比較相手なら同じものを渡す（表と図の集計を描くたびにやり直さない）
  const baseRuns = useMemo(
    () => (baseId !== null && baseRunList !== undefined ? { id: baseId, runs: baseRunList } : null),
    [baseId, baseRunList],
  );
  return (
    <PageRow label="結果" voice="slip" note={kind === "runs" && node.runs.length > 0 ? `run ${node.runs.length} 件` : null} tools={tools}>
      {kind === "runs" && node.runs.length > 0 ? (
        <div className="slip slip--runs">
          <div className="slip__caption">
            <span>runs/</span>
          </div>
          <RunsTable runs={node.runs} base={baseRuns} />
          <ResultCharts nodeId={node.id} runs={node.runs} base={baseRuns} />
        </div>
      ) : null}
      <SummaryBlock summary={node.summary} hasRuns={kind === "runs" && node.runs.length > 0} onSave={onSaveSummary} />
      {kind === "runs" && node.figures.length > 0 ? (
        <div className="slip slip--figures">
          <div className="slip__caption">
            <span>figures/</span>
          </div>
          <Figures nodeId={node.id} figures={node.figures} />
        </div>
      ) : null}
      {node.runNotes !== null && node.runNotes.trim() !== "" ? <RunNotes text={node.runNotes} /> : null}
    </PageRow>
  );
}
