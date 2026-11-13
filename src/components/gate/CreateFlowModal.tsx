/**
 * 子ノードを作る流れのモーダル：ゲート → スキップ入力 → 作成フォーム。
 * スキップは作成時に parentSkip として送り、途中でやめたら記録しない。作成後は新しいノードを選ぶ。
 */
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { missingReflection } from "../../lib/debt";
import type { ExperimentNode } from "../../lib/types";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import { closeCreateFlow, goToStep, useCreateFlowStore } from "../../state/createFlowStore";
import { selectNode } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { notify, reportError } from "../../state/toastStore";
import { sectionFieldId } from "../ui/format";
import { Modal } from "../ui/Modal";
import { CreateForm, type CreateFormValues } from "./CreateForm";
import { GateStep } from "./GateStep";
import { SkipStep } from "./SkipStep";

/** 「考察を書く」：閉じて最初の空欄へ。いまの欄が保存できなければ移らない（下書きは残る）。 */
async function focusFirstEmpty(parent: ExperimentNode): Promise<void> {
  const target = missingReflection(parent)[0] ?? "discussion";
  if (!(await selectNode(parent.id))) return;
  window.setTimeout(() => {
    const el = document.getElementById(sectionFieldId(target));
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }, 30);
}

function focusTreeCard(id: string): void {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-tree-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  });
}

export function CreateFlowModal() {
  const flow = useCreateFlowStore((s) => s.flow);
  const derived = useProjectDerived();
  const root = useProjectStore((s) => s.snapshot?.root ?? null);
  const [submitting, setSubmitting] = useState(false);
  const parent = flow?.parentId == null ? null : derived?.byId.get(flow.parentId) ?? null;
  // 親が（外部の変更などで）消えたら、作成フォームに落とさず流れを閉じる
  const parentLost = flow !== null && flow.parentId !== null && derived !== null && parent === null;

  useEffect(() => {
    if (parentLost) {
      closeCreateFlow();
      notify("親のノードが見つからなくなったので、子ノードの作成をやめました");
    }
  }, [parentLost]);

  if (!flow || !derived || root === null || parentLost) return null;

  const submit = async (values: CreateFormValues) => {
    setSubmitting(true);
    try {
      const result = await api.createNode(root, { parentId: flow.parentId, ...values, parentSkip: flow.parentSkip });
      useProjectStore.getState().applySnapshot(result.snapshot, result.nodeId);
      closeCreateFlow({ restore: false });
      focusTreeCard(result.nodeId);
      notify(`${result.nodeId} を作りました`);
    } catch (error) {
      reportError(error);
    } finally {
      setSubmitting(false);
    }
  };

  if (flow.step === "gate" && parent) {
    return (
      <Modal key="gate" title={`${parent.id} の考察がまだです`} eyebrow="子ノードを作る前に" tone="brake" onClose={() => closeCreateFlow()} restoreFocus={false}>
        <GateStep
          parent={parent}
          debtCount={derived.debtNodes.length}
          onWrite={() => {
            closeCreateFlow({ restore: false });
            void focusFirstEmpty(parent);
          }}
          onSkip={() => goToStep("skip")}
        />
      </Modal>
    );
  }
  if (flow.step === "skip" && parent) {
    return (
      <Modal key="skip" title="理由を書いてスキップ" eyebrow={`${parent.id} ${parent.meta.title}`} tone="brake" onClose={() => closeCreateFlow()} restoreFocus={false}>
        <SkipStep parentId={parent.id} initial={flow.parentSkip} onBack={() => goToStep("gate", null)} onDecide={(skip) => goToStep("form", skip)} />
      </Modal>
    );
  }
  return (
    <Modal
      key="form"
      title={parent ? "子ノードを作る" : "最初のノードを作る"}
      eyebrow={parent ? `親 ${parent.id} ${parent.meta.title}` : undefined}
      onClose={() => closeCreateFlow()}
      restoreFocus={false}
    >
      <CreateForm parent={parent} parentSkip={flow.parentSkip} submitting={submitting} onCancel={() => closeCreateFlow()} onSubmit={(v) => void submit(v)} />
    </Modal>
  );
}
