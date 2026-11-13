/**
 * スキップの入力：理由（必須）と再通知（必須・どちらか）。ここではまだ記録しない。
 * 子ノードが作られるときに createNode の parentSkip として一緒に送る。
 */
import { useId, useState } from "react";
import type { ParentSkipInput, Phase1SkipTriggerType } from "../../lib/types";
import { AutoTextarea } from "../ui/AutoTextarea";

export interface SkipStepProps {
  parentId: string;
  initial: ParentSkipInput | null;
  onBack: () => void;
  onDecide: (skip: ParentSkipInput) => void;
}

const TRIGGERS: ReadonlyArray<{ value: Phase1SkipTriggerType; label: string; note: string }> = [
  { value: "next_child", label: "次に子ノードを作るとき、もう一度聞く", note: "このノードの下にもう 1 つ作ろうとしたら、またこの確認が出ます" },
  { value: "presentation", label: "書き出し（発表準備）のときまで聞かない", note: "書き出す前の確認に、空欄として赤で並びます" },
];

export function SkipStep({ parentId, initial, onBack, onDecide }: SkipStepProps) {
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [trigger, setTrigger] = useState<Phase1SkipTriggerType | null>(initial?.triggerType ?? null);
  const [tried, setTried] = useState(false);
  const reasonId = useId();
  const reasonOk = reason.trim() !== "";
  const ok = reasonOk && trigger !== null;

  const decide = () => {
    setTried(true);
    if (ok && trigger) onDecide({ reason: reason.trim(), triggerType: trigger });
  };

  return (
    <form className="skip-form" onSubmit={(e) => e.preventDefault()} noValidate>
      <label className="field-label" htmlFor={reasonId}>
        いま {parentId} の考察を書かない理由
      </label>
      <AutoTextarea
        id={reasonId}
        className="pen-input pen-input--boxed"
        value={reason}
        minRows={2}
        data-autofocus
        aria-invalid={tried && !reasonOk}
        placeholder="例：兄弟ノードの結果と並べてから考察したい"
        onChange={(e) => setReason(e.target.value)}
      />
      {tried && !reasonOk ? <p className="field-error">理由を書いてください。あとで読み返すのは自分です。</p> : null}
      <fieldset className="trigger-choice" aria-invalid={tried && trigger === null}>
        <legend className="field-label">いつもう一度知らせるか</legend>
        {TRIGGERS.map((t) => (
          <label key={t.value} className={`trigger-choice__item ${trigger === t.value ? "is-checked" : ""}`}>
            <input type="radio" name="skip-trigger" value={t.value} checked={trigger === t.value} onChange={() => setTrigger(t.value)} />
            <span className="trigger-choice__text">
              <span className="trigger-choice__label">{t.label}</span>
              <span className="trigger-choice__note">{t.note}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {tried && trigger === null ? <p className="field-error">どちらかを選んでください。</p> : null}
      <p className="skip-form__note">スキップは、このあと子ノードを作ったときに {parentId} へ記録されます。作るのをやめたら記録されません。</p>
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onBack}>
          戻る
        </button>
        <button type="button" className="btn btn--brake" onClick={decide}>
          この理由でスキップする
        </button>
      </div>
    </form>
  );
}
