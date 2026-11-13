/**
 * ステータスの並び（draft → planned → running → done → reviewed）と現在地。
 * 結果が無いあいだだけ最初の 3 つを手で選べる。skipped は done の位置に朱で示す。
 * どこまで選べるかは「結果があるか」で決まり、遷移そのものはバックエンドが決める。
 */
import type { ManualNodeStatus, NodeStatus } from "../../lib/types";
import { STATUS_LABELS } from "../ui/format";

export interface StatusTrackProps {
  status: NodeStatus;
  hasResults: boolean;
  onChange: (status: ManualNodeStatus) => void;
}

const STEPS: readonly NodeStatus[] = ["draft", "planned", "running", "done", "reviewed"];
const MANUAL: readonly NodeStatus[] = ["draft", "planned", "running"];

function isManual(status: NodeStatus): status is ManualNodeStatus {
  return MANUAL.includes(status);
}

export function StatusTrack({ status, hasResults, onChange }: StatusTrackProps) {
  const position = status === "skipped" ? STEPS.indexOf("done") : STEPS.indexOf(status);
  return (
    <div className="status-track" role="group" aria-label={`ステータス：${STATUS_LABELS[status]}`}>
      <ol className="status-track__steps">
        {STEPS.map((step, i) => {
          const isCurrent = i === position;
          const isSkippedHere = isCurrent && status === "skipped";
          const label = isSkippedHere ? STATUS_LABELS.skipped : STATUS_LABELS[step];
          const selectable = !hasResults && isManual(step);
          const cls = [
            "status-step",
            `status-step--${isSkippedHere ? "skipped" : step}`,
            i < position ? "is-past" : "",
            isCurrent ? "is-current" : "",
          ].join(" ");
          return (
            <li key={step} className={cls}>
              {selectable ? (
                <button
                  type="button"
                  className="status-step__button"
                  aria-pressed={isCurrent}
                  onClick={() => {
                    if (!isCurrent && isManual(step)) onChange(step);
                  }}
                >
                  <span className="status-step__dot" aria-hidden="true" />
                  <span className="status-step__label">{label}</span>
                </button>
              ) : (
                <span className="status-step__static" aria-current={isCurrent ? "step" : undefined}>
                  <span className="status-step__dot" aria-hidden="true" />
                  <span className="status-step__label">{label}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
