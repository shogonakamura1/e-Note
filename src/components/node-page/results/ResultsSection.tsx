/**
 * 結果の境界線と、結果の欄。中身はブロック：数値の結果（runs/ の表と図）と文章（summary.md。数値で測らない実験の結果）。
 * どちらも＋で足し、ブロックの × で外す。run-notes.md（Claude がまとめた実行の記録）があれば、いちばん下に畳んで出す。
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import type { ExperimentNode } from "../../../lib/types";
import { InertMarkdown } from "../../ui/InertMarkdown";
import { RemoveButton } from "../rows/Block";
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
  /** 数値の結果のブロック（runs/ の表と図）を出すか。 */
  showRuns: boolean;
  /** 文章のブロック（summary.md）を出すか。 */
  showText: boolean;
  /** ＋で出したばかりの空の文章ブロック（書く状態で開く）。 */
  textEditing: boolean;
  onRemoveRuns: () => void;
  onRemoveText: () => void;
  /** ＋（まだ無いブロックを足す）。 */
  add: ReactNode;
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

export function ResultsRow({ node, base, onSaveSummary, showRuns, showText, textEditing, onRemoveRuns, onRemoveText, add }: ResultsSectionProps) {
  const baseId = base !== null && base.hasResults ? base.id : null;
  const baseRunList = base?.runs;
  // 同じ比較相手なら同じものを渡す（表と図の集計を描くたびにやり直さない）
  const baseRuns = useMemo(
    () => (baseId !== null && baseRunList !== undefined ? { id: baseId, runs: baseRunList } : null),
    [baseId, baseRunList],
  );
  const hasRuns = node.runs.length > 0;
  return (
    <PageRow label="結果" voice="slip" note={showRuns && hasRuns ? `run ${node.runs.length} 件` : null}>
      {showRuns ? (
        <div className="block block--runs">
          <div className="slip slip--runs">
            <div className="slip__caption">
              <span>runs/</span>
              <span className="slip__actions">
                <RemoveButton label="数値の結果のブロック" confirm={false} onRemove={onRemoveRuns} />
              </span>
            </div>
            {hasRuns ? (
              <>
                <RunsTable runs={node.runs} base={baseRuns} />
                <ResultCharts nodeId={node.id} runs={node.runs} base={baseRuns} />
              </>
            ) : (
              <p className="slip__empty">
                <code>runs/&lt;run名&gt;/metrics.json</code> を置くと出ます。
              </p>
            )}
          </div>
          {node.figures.length > 0 ? (
            <div className="slip slip--figures">
              <div className="slip__caption">
                <span>figures/</span>
              </div>
              <Figures nodeId={node.id} figures={node.figures} />
            </div>
          ) : null}
        </div>
      ) : null}
      {showText ? (
        <SummaryBlock summary={node.summary} hasRuns={showRuns && hasRuns} startEditing={textEditing} onSave={onSaveSummary} onRemove={onRemoveText} />
      ) : null}
      {node.runNotes !== null && node.runNotes.trim() !== "" ? <RunNotes text={node.runNotes} /> : null}
      {add}
    </PageRow>
  );
}
