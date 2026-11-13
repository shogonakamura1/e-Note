/**
 * 子ノードゲート。親の「予測とのズレ」「考察」のどれが空か、結果がまだ無いならその旨、
 * 前回のスキップ理由、いまの考察負債を見せて、書く（主）か理由付きでスキップするかを選ばせる。
 */
import { missingReflection } from "../../lib/debt";
import type { ExperimentNode } from "../../lib/types";
import { TRIGGER_LABELS, formatMonthDay } from "../ui/format";

export interface GateStepProps {
  parent: ExperimentNode;
  debtCount: number;
  onWrite: () => void;
  onSkip: () => void;
}

export function GateStep({ parent, debtCount, onWrite, onSkip }: GateStepProps) {
  const missing = missingReflection(parent);
  const missingGap = missing.includes("gap");
  const missingDiscussion = missing.includes("discussion");
  const skip = parent.meta.skip;
  return (
    <div className="gate">
      <p className="gate__lead">
        {parent.id}「{parent.meta.title}」から何がわかったかを書かないまま、次の実験に進もうとしています。
      </p>
      <ul className="gate__checklist" aria-label="まだ書かれていない欄">
        <li className={missingGap ? "is-missing" : "is-done"}>
          <span className="gate__box" aria-hidden="true" />
          予測とのズレ{missingGap ? "　まだ" : "　書いた"}
        </li>
        <li className={missingDiscussion ? "is-missing" : "is-done"}>
          <span className="gate__box" aria-hidden="true" />
          考察{missingDiscussion ? "　まだ" : "　書いた"}
        </li>
      </ul>
      {!parent.hasResults ? (
        <p className="gate__note">
          {parent.id} にはまだ結果が入っていません。結果を見ずに次を決めると、何がわかって次に進んだのかが残りません。
        </p>
      ) : null}
      {skip ? (
        <p className="gate__note">
          前にも {formatMonthDay(skip.createdAt)} にスキップしています：「{skip.reason}」（再通知：
          {TRIGGER_LABELS[skip.triggerType] ?? skip.triggerType}）
        </p>
      ) : null}
      <p className={`gate__debt ${debtCount > 0 ? "is-owing" : ""}`}>
        いまの考察負債 <strong>{debtCount}</strong> 件
      </p>
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onSkip}>
          理由を書いてスキップ
        </button>
        <button type="button" className="btn btn--primary" data-autofocus onClick={onWrite}>
          考察を書く
        </button>
      </div>
    </div>
  );
}
