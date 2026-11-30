/**
 * runs の表。平均 ± std の行つき。まだ届いていない run・壊れた run には印を付ける。
 * 比較相手（いちばん近い祖先の実験）に結果があれば「<id> との差」の行を足し、
 * run が少ないとき・差が seed のばらつき以下のときは表の下で知らせる（表示だけ。止めない）。
 */
import { useMemo } from "react";
import {
  MIN_RUNS_FOR_VARIANCE,
  compareToBase,
  formatMetric,
  formatSignedMetric,
  measuredRunCount,
  summarizeRuns,
  type MetricComparison,
  type RunsTable as RunsTableModel,
} from "../../../lib/stats";
import type { RunData } from "../../../lib/types";

export interface RunsTableBase {
  id: string;
  runs: readonly RunData[];
}

export interface RunsTableProps {
  runs: readonly RunData[];
  /** 比較相手（いちばん近い祖先の実験）。無ければ差の行は出さない。 */
  base?: RunsTableBase | null;
}

interface DeltaRowProps {
  baseId: string;
  table: RunsTableModel;
  comparisons: ReadonlyMap<string, MetricComparison>;
}

function DeltaRow({ baseId, table, comparisons }: DeltaRowProps) {
  return (
    <tr className="runs-table__delta">
      <th scope="row">{baseId} との差</th>
      {table.metricNames.map((name) => {
        const c = comparisons.get(name);
        return (
          <td key={name} className={`is-num ${c?.withinNoise ? "is-within-noise" : ""}`}>
            {c === undefined ? "—" : formatSignedMetric(c.delta)}
            {c?.withinNoise ? <span className="runs-table__flag runs-table__flag--noise">ばらつき内</span> : null}
          </td>
        );
      })}
    </tr>
  );
}

function fewRunsNote(count: number): string | null {
  if (count === 0 || count >= MIN_RUNS_FOR_VARIANCE) return null;
  if (count === 1) {
    return `run が 1 つだけなので、seed によるばらつきが分かりません。同じ設定で seed を変えて ${MIN_RUNS_FOR_VARIANCE} run 以上回すと、差が偶然かどうかを判断しやすくなります。`;
  }
  return `run が ${count} つだと、ばらつき（std）の見積もり自体が大きくぶれます。差があると言うなら ${MIN_RUNS_FOR_VARIANCE} run 以上を目安に。`;
}

function noiseNote(baseId: string, c: MetricComparison): string {
  return `${c.name}：${baseId} との差 ${formatSignedMetric(c.delta)} は、seed のばらつき（std ${formatMetric(c.noise ?? 0)}）以下です。この run 数では差があるとは言えません。`;
}

interface VarianceNotesProps {
  table: RunsTableModel;
  baseId: string | null;
  comparisons: readonly MetricComparison[];
}

function VarianceNotes({ table, baseId, comparisons }: VarianceNotesProps) {
  // seed を順に回している最中（まだ届いていない run がある）は、run 数の注意を出さない
  const inProgress = table.rows.some((row) => row.pending);
  const notes = [
    inProgress ? null : fewRunsNote(measuredRunCount(table)),
    ...(baseId === null ? [] : comparisons.filter((c) => c.withinNoise).map((c) => noiseNote(baseId, c))),
  ].filter((note): note is string => note !== null);
  if (notes.length === 0) return null;
  return (
    // list-style: none でもリストとして読み上げられるよう role を明示する（Safari / VoiceOver）
    <ul className="variance-notes" role="list" aria-label="ばらつきについての注意">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

export function RunsTable({ runs, base = null }: RunsTableProps) {
  const table = useMemo(() => summarizeRuns(runs), [runs]);
  const baseRuns = base?.runs;
  const comparisons = useMemo(
    () => (baseRuns === undefined ? [] : compareToBase(table, summarizeRuns(baseRuns))),
    [table, baseRuns],
  );
  const byName = useMemo(() => new Map(comparisons.map((c) => [c.name, c])), [comparisons]);
  if (table.rows.length === 0) return null;
  const baseId = base?.id ?? null;
  return (
    <div className="runs-table__wrap">
      <table className="runs-table">
        <thead>
          <tr>
            <th scope="col">run</th>
            {table.metricNames.map((name) => (
              <th key={name} scope="col" className="is-num">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.run} className={row.pending ? "is-pending" : row.error ? "is-error" : undefined}>
              <th scope="row">
                {row.run}
                {row.pending ? <span className="runs-table__flag">未着</span> : null}
                {row.error ? (
                  <span className="runs-table__flag runs-table__flag--error" title={row.error}>
                    読めない
                  </span>
                ) : null}
              </th>
              {table.metricNames.map((name) => {
                const v = row.values[name];
                return (
                  <td key={name} className="is-num">
                    {v === null || v === undefined ? "—" : formatMetric(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">平均 ± std</th>
            {table.summaries.map((s) => (
              <td key={s.name} className="is-num">
                {s.mean === null ? "—" : formatMetric(s.mean)}
                {s.std === null ? null : <span className="runs-table__std"> ± {formatMetric(s.std)}</span>}
                <span className="runs-table__n">n={s.count}</span>
              </td>
            ))}
          </tr>
          {baseId !== null && comparisons.length > 0 ? <DeltaRow baseId={baseId} table={table} comparisons={byName} /> : null}
        </tfoot>
      </table>
      {table.rows.some((r) => r.error) ? (
        <ul className="runs-table__errors">
          {table.rows
            .filter((r) => r.error)
            .map((r) => (
              <li key={r.run}>
                {r.run}：{r.error}
              </li>
            ))}
        </ul>
      ) : null}
      <VarianceNotes table={table} baseId={baseId} comparisons={comparisons} />
    </div>
  );
}
