/**
 * 予測の欄。状態（predictionState）はバックエンドの判定をそのまま使い、画面では再判定しない。
 * docs/architecture.md 6.5 の表のとおりに出し分ける。
 */
import type { ReactNode } from "react";
import type { ExperimentNode, PredictionState } from "../../lib/types";
import { useProjectStore } from "../../state/projectStore";
import { SECTION_LABELS, sectionFieldId } from "../ui/format";
import { PageRow } from "./PageRow";
import { WritingAid } from "./guide/WritingAid";
import { PenField } from "./PenField";
import { CornerStamp } from "./stamps/CornerStamp";
import { DateStamp } from "./stamps/DateStamp";

export interface PredictionRowProps {
  node: ExperimentNode;
  onSave: (value: string) => Promise<void>;
  /** このプロジェクトで記録している指標名（書き方の目安「どの指標が」に使う）。 */
  metricNames: readonly string[];
}

const READ_ONLY: readonly PredictionState[] = ["locked", "tampered"];

const HINTS: Record<PredictionState, string> = {
  open: "結果が入るとロックされます。いまのうちに、どうなると思うかを理由と一緒に。",
  locked: "結果を取り込んだ時点の予測です。ここはもう書き換えられません。",
  missing: "予測を書かないまま結果が入りました。いま書くと後付けとして記録されます。",
  late: "結果が入ったあとに書いた予測です（後付け）。",
  tampered: "ロックされたあとでファイルの予測が書き換えられています。",
};

interface StampProps {
  node: ExperimentNode;
  fresh: boolean;
  onPressed: () => void;
}

function Stamp({ node, fresh, onPressed }: StampProps): ReactNode {
  switch (node.predictionState) {
    case "locked":
      return <DateStamp lockedAt={node.meta.predictionLockedAt} fresh={fresh} onPressed={onPressed} />;
    case "missing":
      return <CornerStamp lines={["予測", "なし"]} title="予測なしで結果が入った" fresh={fresh} onPressed={onPressed} />;
    case "late":
      return <CornerStamp lines={["後付"]} title="結果が入ったあとに書いた予測" />;
    case "tampered":
      return <CornerStamp lines={["ロック後", "変更"]} title="ロック後に予測が書き換えられた" />;
    case "open":
      return null;
  }
}

export function PredictionRow({ node, onSave, metricNames }: PredictionRowProps) {
  const fresh = useProjectStore((s) => Boolean(s.freshLocks[node.id]));
  const consume = useProjectStore((s) => s.consumeFreshLock);
  const state = node.predictionState;
  const readOnly = READ_ONLY.includes(state);

  return (
    <PageRow label={SECTION_LABELS.prediction} voice="pen" htmlFor={readOnly ? undefined : sectionFieldId("prediction")}>
      <PenField
        fieldId={sectionFieldId("prediction")}
        label={SECTION_LABELS.prediction}
        remote={node.sections.prediction}
        onSave={onSave}
        readOnly={readOnly}
        placeholder="どうなると思うか。なぜそう思うか。"
        aside={<Stamp node={node} fresh={fresh} onPressed={() => consume(node.id)} />}
        hint={<span className={`prediction-hint prediction-hint--${state}`}>{HINTS[state]}</span>}
        // ロック後は書き直せないので、目安と例は出さない
        below={readOnly ? undefined : (value) => <WritingAid section="prediction" value={value} metricNames={metricNames} />}
      />
    </PageRow>
  );
}
