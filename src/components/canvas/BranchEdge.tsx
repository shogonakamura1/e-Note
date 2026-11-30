/** エッジ：親の右端から子の左端へ折れ線。変更キー数（Δ2）を子の手前に添える。 */
import { BaseEdge, type EdgeProps } from "@xyflow/react";
import { COLUMN_GAP } from "./canvasModel";
import type { BranchEdgeType } from "./canvasModel";

const CORNER = 8;

export function BranchEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<BranchEdgeType>) {
  const bus = targetX - COLUMN_GAP / 2;
  const dy = targetY - sourceY;
  const r = Math.min(CORNER, Math.abs(dy) / 2, Math.abs(targetX - bus));
  const path =
    Math.abs(dy) < 1
      ? `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`
      : `M ${sourceX} ${sourceY} L ${bus - r} ${sourceY} Q ${bus} ${sourceY} ${bus} ${sourceY + Math.sign(dy) * r} ` +
        `L ${bus} ${targetY - Math.sign(dy) * r} Q ${bus} ${targetY} ${bus + r} ${targetY} L ${targetX} ${targetY}`;
  const count = data?.count ?? null;
  const caution = data?.caution ?? false;
  return (
    <>
      <BaseEdge id={id} path={path} className={`branch-edge ${caution ? "is-caution" : ""} ${data?.toIssue ? "is-issue" : ""}`} />
      {count !== null ? (
        <text
          x={targetX - 6}
          y={targetY - 6}
          textAnchor="end"
          className={`branch-edge__label ${caution ? "is-caution" : ""} ${count === 0 ? "is-zero" : ""}`}
        >
          Δ{count}
        </text>
      ) : null}
    </>
  );
}
