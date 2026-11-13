/**
 * 考察スキップの記録。有効なら朱の帯（理由・再通知の条件・日付）、解消済みなら小さな一行。
 */
import { hasActiveSkip } from "../../lib/debt";
import type { ExperimentNode } from "../../lib/types";
import { TRIGGER_LABELS, formatMonthDay } from "../ui/format";

export interface SkipBandProps {
  node: ExperimentNode;
}

export function SkipBand({ node }: SkipBandProps) {
  const skip = node.meta.skip;
  if (!skip) return null;
  if (!hasActiveSkip(node)) {
    return (
      <p className="skip-resolved">
        一度スキップして {formatMonthDay(skip.resolvedAt)} に書いた
        <span className="skip-resolved__reason">（スキップの理由：{skip.reason}）</span>
      </p>
    );
  }
  return (
    <aside className="skip-band" aria-label="考察をスキップ中">
      <p className="skip-band__head">
        <span className="skip-band__mark" aria-hidden="true">
          負債
        </span>
        考察をスキップ中
        <span className="skip-band__date">{formatMonthDay(skip.createdAt)} から</span>
      </p>
      <p className="skip-band__reason">{skip.reason}</p>
      <p className="skip-band__trigger">再通知：{TRIGGER_LABELS[skip.triggerType] ?? skip.triggerType}</p>
    </aside>
  );
}
