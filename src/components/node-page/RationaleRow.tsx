/** 判断理由（rationale）。ルートは「なぜここから始めるか」、子は「親 0001 からの判断」。 */
import type { ExperimentNode } from "../../lib/types";
import { openCard, runSave } from "../../state/projectActions";
import { PageRow } from "./PageRow";
import { PenField } from "./PenField";
import { AddBlock, TEXT_BLOCK, TextBlock, useTextBlock } from "./rows/Block";

export interface RationaleRowProps {
  node: ExperimentNode;
  /** 表示上の親。ルート扱いなら null。 */
  parent: ExperimentNode | null;
  isOrphan: boolean;
  onSave: (value: string) => Promise<void>;
}

const FIELD_ID = "field-rationale";

export function RationaleRow({ node, parent, isOrphan, onSave }: RationaleRowProps) {
  const label = !parent
    ? "なぜここから始めるか"
    : parent.meta.type === "start"
      ? `出発点 ${parent.id} からの判断`
      : `親 ${parent.id} からの判断`;
  const block = useTextBlock("rationale", FIELD_ID, node.meta.rationale ?? "");
  const note = parent ? (
    <button type="button" className="link-button" onClick={() => void openCard(parent.id)}>
      {parent.id} {parent.meta.title}
    </button>
  ) : isOrphan ? (
    <span className="page-row__warn">親 {node.meta.parent} が見つかりません</span>
  ) : null;

  return (
    <PageRow label={label} note={note} voice="pen" htmlFor={block.show ? FIELD_ID : undefined} className="page-row--rationale">
      {block.show ? (
        <TextBlock
          label={label}
          hasContent={(node.meta.rationale ?? "").trim() !== ""}
          onRemove={() => {
            block.hide();
            if ((node.meta.rationale ?? "").trim() !== "") void runSave(() => onSave(""));
          }}
        >
          <PenField
            fieldId={FIELD_ID}
            label={label}
            remote={node.meta.rationale ?? ""}
            onSave={onSave}
            minRows={1}
            size="lead"
            placeholder={parent ? "親の結果を見て、なぜこの実験をするのか" : "この研究の出発点として何を確かめるのか"}
          />
        </TextBlock>
      ) : (
        <AddBlock label={label} row="rationale" options={TEXT_BLOCK} onAdd={block.reveal} />
      )}
    </PageRow>
  );
}
