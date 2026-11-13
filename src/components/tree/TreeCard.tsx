/**
 * ツリーのカード：ステータスの印、id、タイトル、親から変えたキー（例: temperature +1）。
 * 変更 2 キー以上で理由が無ければ注意色。負債中は朱の印。予測なしは印。question は「？」と破線。
 * 選択中は紙色にしてページとつながって見せる。Tab で到達、Enter / Space で選択、上下キーで行移動。
 */
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { KeyboardEvent } from "react";
import { hasActiveSkip } from "../../lib/debt";
import { selectNode } from "../../state/projectActions";
import { STATUS_LABELS, shortKey } from "../ui/format";
import { useTreeKeyboard } from "./treeKeyboard";
import type { TreeCardNode } from "./treeModel";

interface ChangedKeysProps {
  data: TreeCardNode["data"];
}

function ChangedKeys({ data }: ChangedKeysProps) {
  const diff = data.diff;
  if (!diff) return null;
  const counted = diff.changes.filter((c) => c.keyClass !== "ignored");
  if (counted.length === 0) return <span className="tree-card__keys is-none">変更なし</span>;
  const first = counted.find((c) => c.keyClass !== "env") ?? counted[0];
  const caution = diff.needsControlReason && (data.treeNode.node.meta.diffOverrideReason ?? "").trim() === "";
  return (
    <span className={`tree-card__keys ${caution ? "is-caution" : ""}`} title={counted.map((c) => c.key).join("\n")}>
      {shortKey(first.key)}
      {counted.length > 1 ? <span className="tree-card__more"> +{counted.length - 1}</span> : null}
    </span>
  );
}

export function TreeCard({ id, data }: NodeProps<TreeCardNode>) {
  const node = data.treeNode.node;
  const isQuestion = node.meta.type === "question";
  const owing = hasActiveSkip(node);
  const status = isQuestion ? "question" : node.meta.status;
  const onKeyDown = useTreeKeyboard(id);
  const label = `${node.id} ${node.meta.title}。${isQuestion ? "疑問" : STATUS_LABELS[node.meta.status]}${owing ? "、考察負債" : ""}`;

  return (
    <div className={`tree-card tree-card--${status} ${data.selected ? "is-selected" : ""} ${isQuestion ? "is-question" : ""}`}>
      <Handle type="target" position={Position.Left} className="tree-card__handle" isConnectable={false} />
      <button
        type="button"
        className="tree-card__button nopan"
        data-tree-id={id}
        onClick={() => void selectNode(id)}
        aria-current={data.selected ? "page" : undefined}
        aria-label={label}
        onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => onKeyDown(e)}
      >
        <span className={`status-mark status-mark--${status}`} aria-hidden="true">
          {isQuestion ? "?" : null}
        </span>
        <span className="tree-card__body">
          <span className="tree-card__line">
            <span className="tree-card__id">{node.id}</span>
            <span className="tree-card__title">{node.meta.title}</span>
          </span>
          <span className="tree-card__line tree-card__line--meta">
            <ChangedKeys data={data} />
            {data.treeNode.isOrphan ? <span className="tree-card__flag">親なし</span> : null}
            {node.predictionState === "missing" ? <span className="tree-card__flag tree-card__flag--brake">予測なし</span> : null}
            {owing ? <span className="tree-card__debt">負債</span> : null}
          </span>
        </span>
      </button>
      <Handle type="source" position={Position.Bottom} className="tree-card__handle tree-card__handle--source" isConnectable={false} />
    </div>
  );
}
