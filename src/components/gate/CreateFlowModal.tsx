/**
 * ノードを作る流れのモーダル（docs/architecture.md 6.6）。
 * - 実験：ゲートを持つノードの gate を見て、ゲート → スキップ入力 → 作成フォーム。作ったら新しいカードを開いて問いへ
 * - issue：ゲートなしで issue の作成フォーム。作ったあとも、いま開いているカードはそのまま
 * - 出発点：新しい木の最初のノード。ゲートなしで作成フォーム。作ったら出発点のカードを開く
 * スキップは作成時に parentSkip として送り、途中でやめたら記録しない。
 */
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { missingReflection } from "../../lib/debt";
import type { ExperimentNode } from "../../lib/types";
import { useProjectDerived } from "../../hooks/useProjectDerived";
import { closeCreateFlow, goToStep, useCreateFlowStore, type CreateFlow } from "../../state/createFlowStore";
import { openCard } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { revealRow } from "../../state/revealStore";
import { notify, reportError } from "../../state/toastStore";
import { sectionFieldId } from "../ui/format";
import { Modal } from "../ui/Modal";
import { CreateForm, type CreateFormValues } from "./CreateForm";
import { IssueForm, type IssueFormValues } from "./IssueForm";
import { StartForm, type StartFormValues } from "./StartForm";
import { GateStep } from "./GateStep";
import { SkipStep } from "./SkipStep";

/** 「考察を書く」：閉じて最初の空欄へ。いまの欄が保存できなければ移らない（下書きは残る）。 */
async function focusFirstEmpty(parent: ExperimentNode): Promise<void> {
  const target = missingReflection(parent)[0] ?? "discussion";
  if (!(await openCard(parent.id, { focus: false }))) return;
  // 空の欄は＋だけなので、先に文章のブロックを出す
  const root = useProjectStore.getState().snapshot?.root;
  if (root) revealRow(root, parent.id, target);
  // 開いたカードが描かれてから、カードの中だけをスクロールして欄へ（キャンバス自体は動かさない）
  window.setTimeout(() => {
    const el = document.getElementById(sectionFieldId(target));
    const scroller = el?.closest<HTMLElement>(".open-card__scroll");
    if (el && scroller) {
      const offset = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      scroller.scrollTop += offset - scroller.clientHeight / 3;
    }
    el?.focus({ preventScroll: true });
  }, 60);
}

/** 作ったカードは開いた状態になるので、最初に書く欄（問い）へフォーカスを移す。 */
function focusNewCard(root: string, nodeId: string): void {
  // 新しい実験は欄が空（＋だけ）。まず問いの文章のブロックを出して、そこへ
  revealRow(root, nodeId, "question");
  window.setTimeout(() => {
    document.getElementById(sectionFieldId("question"))?.focus({ preventScroll: true });
  }, 60);
}

interface FlowModalProps {
  root: string;
  flow: CreateFlow;
  parent: ExperimentNode | null;
  carrier: ExperimentNode | null;
  debtCount: number;
  rootLabel: string;
}

interface IssueFlowProps {
  root: string;
  /** 思いついた実験。null ならどの実験にも属さない issue。 */
  parent: ExperimentNode | null;
}

/** issue を書く。作ったあとは、いま開いているカードを開いたままにする（思いつきを書いてすぐ戻れる）。 */
function IssueFlow({ root, parent }: IssueFlowProps) {
  const [submitting, setSubmitting] = useState(false);
  const submit = async (values: IssueFormValues) => {
    setSubmitting(true);
    try {
      const result = await api.createNode(root, {
        parentId: parent?.id ?? null,
        nodeType: "issue",
        title: values.title,
        slug: values.slug,
        rationale: "",
        body: values.body,
        parentSkip: null,
        closes: false,
        configFrom: null,
      });
      useProjectStore.getState().applySnapshot(result.snapshot);
      closeCreateFlow();
      notify(`#${result.nodeId} を書きました`);
    } catch (error) {
      reportError(error);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal key="issue" title={parent ? `${parent.id} に issue を書く` : "issue を書く"} eyebrow={parent?.meta.title} onClose={() => closeCreateFlow()} restoreFocus={false}>
      <IssueForm submitting={submitting} onCancel={() => closeCreateFlow()} onSubmit={(v) => void submit(v)} />
    </Modal>
  );
}

/** 実験を作る。ゲートを持つノード（carrier）の gate が required ならゲート → スキップ → フォーム。 */
function ExperimentFlow({ root, flow, parent, carrier, debtCount, rootLabel }: FlowModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const submit = async (values: CreateFormValues) => {
    setSubmitting(true);
    try {
      const result = await api.createNode(root, {
        parentId: flow.parentId,
        nodeType: "experiment",
        title: values.title,
        slug: values.slug,
        rationale: values.rationale,
        body: "",
        parentSkip: flow.parentSkip,
        closes: values.closes,
        configFrom: null,
      });
      useProjectStore.getState().applySnapshot(result.snapshot, result.nodeId);
      closeCreateFlow({ restore: false });
      focusNewCard(root, result.nodeId);
      notify(`${result.nodeId} を作りました`);
    } catch (error) {
      reportError(error);
    } finally {
      setSubmitting(false);
    }
  };

  if (flow.step === "gate" && carrier) {
    return (
      <Modal key="gate" title={`${carrier.id} の考察がまだです`} eyebrow="実験を作る前に" tone="brake" onClose={() => closeCreateFlow()} restoreFocus={false}>
        <GateStep
          parent={carrier}
          debtCount={debtCount}
          onWrite={() => {
            closeCreateFlow({ restore: false });
            void focusFirstEmpty(carrier);
          }}
          onSkip={() => goToStep("skip")}
        />
      </Modal>
    );
  }
  if (flow.step === "skip" && carrier) {
    return (
      <Modal key="skip" title="理由を書いてスキップ" eyebrow={`${carrier.id} ${carrier.meta.title}`} tone="brake" onClose={() => closeCreateFlow()} restoreFocus={false}>
        <SkipStep parentId={carrier.id} initial={flow.parentSkip} onBack={() => goToStep("gate", null)} onDecide={(skip) => goToStep("form", skip)} />
      </Modal>
    );
  }
  const eyebrow = !parent
    ? undefined
    : parent.meta.type === "issue"
      ? `issue #${parent.id} から`
      : parent.meta.type === "start"
        ? `出発点 ${parent.id} ${parent.meta.title}`
        : `親 ${parent.id} ${parent.meta.title}`;
  return (
    <Modal key="form" title={parent ? "実験を作る" : rootLabel} eyebrow={eyebrow} onClose={() => closeCreateFlow()} restoreFocus={false}>
      <CreateForm
        parent={parent}
        carrier={carrier}
        parentSkip={flow.parentSkip}
        submitting={submitting}
        rootLabel={rootLabel}
        onCancel={() => closeCreateFlow()}
        onSubmit={(v) => void submit(v)}
      />
    </Modal>
  );
}

interface StartFlowProps {
  root: string;
  configSources: readonly ExperimentNode[];
}

/** 出発点を作る。作ったら出発点のカードを開く。 */
function StartFlow({ root, configSources }: StartFlowProps) {
  const [submitting, setSubmitting] = useState(false);
  const submit = async (values: StartFormValues) => {
    setSubmitting(true);
    try {
      const result = await api.createNode(root, {
        parentId: null,
        nodeType: "start",
        title: values.title,
        slug: values.slug,
        rationale: "",
        body: values.body,
        parentSkip: null,
        closes: false,
        configFrom: values.configFrom,
      });
      useProjectStore.getState().applySnapshot(result.snapshot, result.nodeId);
      closeCreateFlow({ restore: false });
      notify(`${result.nodeId} を作りました`);
    } catch (error) {
      reportError(error);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal key="start" title="出発点を作る" onClose={() => closeCreateFlow()} restoreFocus={false}>
      <StartForm configSources={configSources} submitting={submitting} onCancel={() => closeCreateFlow()} onSubmit={(v) => void submit(v)} />
    </Modal>
  );
}

export function CreateFlowModal() {
  const flow = useCreateFlowStore((s) => s.flow);
  const derived = useProjectDerived();
  const root = useProjectStore((s) => s.snapshot?.root ?? null);
  const parent = flow?.parentId == null ? null : (derived?.byId.get(flow.parentId) ?? null);
  const carrier = flow?.carrierId == null ? null : (derived?.byId.get(flow.carrierId) ?? null);
  // 親かゲートを持つノードが（外部の変更などで）消えたら、作成フォームに落とさず流れを閉じる
  const lost =
    flow !== null && derived !== null && ((flow.parentId !== null && parent === null) || (flow.carrierId !== null && carrier === null));

  useEffect(() => {
    if (lost) {
      closeCreateFlow();
      notify("親のノードが見つからなくなったので、作るのをやめました");
    }
  }, [lost]);

  if (!flow || !derived || root === null || lost) return null;
  // 親なしの実験は画面からは作らない（新しい木は出発点から）。API の後方互換のためだけに名前を残す
  const rootLabel = "実験を作る";
  if (flow.kind === "issue") return <IssueFlow root={root} parent={parent} />;
  if (flow.kind === "start") {
    // config.yaml をコピーできるのは、条件を持つノード（実験と出発点）。新しい順
    const configSources = derived.tree.order
      .map((id) => derived.byId.get(id))
      .filter((n): n is ExperimentNode => n !== undefined && n.meta.type !== "issue")
      .sort((a, b) => b.id.localeCompare(a.id));
    return <StartFlow root={root} configSources={configSources} />;
  }
  return (
    <ExperimentFlow
      root={root}
      flow={flow}
      parent={parent}
      carrier={carrier}
      debtCount={derived.debtNodes.length}
      rootLabel={rootLabel}
    />
  );
}
