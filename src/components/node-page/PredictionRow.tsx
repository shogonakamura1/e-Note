/**
 * 予測の欄。状態（predictionState）はバックエンドの判定をそのまま使い、画面では再判定しない。
 * docs/architecture.md 6.5 の表のとおりに出し分ける。
 */
import type { ReactNode } from "react";
import type { ExperimentNode, PredictionState } from "../../lib/types";
import { useProjectStore } from "../../state/projectStore";
import { SECTION_LABELS, sectionFieldId } from "../ui/format";
import { PageRow } from "./PageRow";
import { PenField } from "./PenField";
import { CornerStamp } from "./stamps/CornerStamp";
import { DateStamp } from "./stamps/DateStamp";
import { AddBlock, TEXT_BLOCK, TextBlock, useTextBlock } from "./rows/Block";
import { runSave } from "../../state/projectActions";

export interface PredictionRowProps {
  node: ExperimentNode;
  onSave: (value: string) => Promise<void>;
}

const READ_ONLY: readonly PredictionState[] = ["locked", "tampered"];

const HINTS: Record<PredictionState, string | null> = {
  open: "結果が入るとロックされます",
  locked: null,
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

export function PredictionRow({ node, onSave }: PredictionRowProps) {
  const fresh = useProjectStore((s) => Boolean(s.freshLocks[node.id]));
  const consume = useProjectStore((s) => s.consumeFreshLock);
  const state = node.predictionState;
  const readOnly = READ_ONLY.includes(state);
  // 予測がまだ空で結果も無いうちは＋だけ（結果が入ったあとは印と一緒に欄を出す）
  const block = useTextBlock("prediction", sectionFieldId("prediction"), node.sections.prediction);
  const shown = state !== "open" || block.show;

  return (
    <PageRow label={SECTION_LABELS.prediction} voice="pen" htmlFor={readOnly || !shown ? undefined : sectionFieldId("prediction")}>
      {shown ? (
        <TextBlock
          label={SECTION_LABELS.prediction}
          hasContent={node.sections.prediction.trim() !== ""}
          onRemove={
            readOnly
              ? undefined
              : () => {
                  block.hide();
                  if (node.sections.prediction.trim() !== "") void runSave(() => onSave(""));
                }
          }
        >
          <PenField
            fieldId={sectionFieldId("prediction")}
            label={SECTION_LABELS.prediction}
            remote={node.sections.prediction}
            onSave={onSave}
            readOnly={readOnly}
            aside={<Stamp node={node} fresh={fresh} onPressed={() => consume(node.id)} />}
            hint={HINTS[state] === null ? undefined : <span className={`prediction-hint prediction-hint--${state}`}>{HINTS[state]}</span>}
          />
        </TextBlock>
      ) : (
        <AddBlock label={SECTION_LABELS.prediction} row="prediction" options={TEXT_BLOCK} onAdd={block.reveal} />
      )}
    </PageRow>
  );
}
