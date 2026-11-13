/** runs の表。平均 ± std の行つき。まだ届いていない run・壊れた run には印を付ける。 */
import { useMemo } from "react";
import { formatMetric, summarizeRuns } from "../../../lib/stats";
import type { RunData } from "../../../lib/types";

export interface RunsTableProps {
  runs: readonly RunData[];
}

export function RunsTable({ runs }: RunsTableProps) {
  const table = useMemo(() => summarizeRuns(runs), [runs]);
  if (table.rows.length === 0) return null;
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
    </div>
  );
}
