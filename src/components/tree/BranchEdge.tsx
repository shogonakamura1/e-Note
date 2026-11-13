/**
 * エッジ：親の左下から子の左へ折れ線。変更キー数（Δ2）を枝の付け根の左に添える。
 */
import { BaseEdge, type EdgeProps } from "@xyflow/react";
import type { TreeEdgeType } from "./treeModel";

const CORNER = 6;

export function BranchEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<TreeEdgeType>) {
  const r = Math.min(CORNER, Math.abs(targetY - sourceY), Math.abs(targetX - sourceX));
  const path = `M ${sourceX} ${sourceY} L ${sourceX} ${targetY - r} Q ${sourceX} ${targetY} ${sourceX + r} ${targetY} L ${targetX} ${targetY}`;
  const count = data?.count ?? null;
  const caution = data?.caution ?? false;
  return (
    <>
      <BaseEdge id={id} path={path} className={`branch-edge ${caution ? "is-caution" : ""}`} />
      {count !== null ? (
        <text
          x={sourceX - 5}
          y={targetY + 3.5}
          textAnchor="end"
          className={`branch-edge__label ${caution ? "is-caution" : ""} ${count === 0 ? "is-zero" : ""}`}
        >
          Δ{count}
        </text>
      ) : null}
    </>
  );
}
