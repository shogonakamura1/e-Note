/**
 * 人間が書く欄の下に置く手がかり：書いた文から見た「目安」のチェックと、開いて読める「書き方の例」。
 * 表示だけで、保存・ゲート・ステータスには関わらない（止めない）。朱は使わない（朱はブレーキだけ）。
 */
import { checkWriting } from "../../../lib/writingCheck";
import type { SectionKey } from "../../../lib/types";
import { SECTION_LABELS } from "../../ui/format";
import { WRITING_GUIDES } from "./writingGuide";

export interface WritingAidProps {
  section: SectionKey;
  /** いま欄に見えている文（打っている途中を含む）。 */
  value: string;
  /** このプロジェクトで記録している指標名。予測の「どの指標が」の手がかりに使う。 */
  metricNames?: readonly string[];
}

interface ChecklistProps {
  section: SectionKey;
  value: string;
  metricNames: readonly string[];
}

function Checklist({ section, value, metricNames }: ChecklistProps) {
  const checks = checkWriting(section, value, { metricNames });
  if (checks.length === 0) return null;
  return (
    <div className="writing-check">
      <span className="writing-check__caption" title="書いた言葉から自動で見ている目安です。外れることがあります">
        目安
      </span>
      <ul className="writing-check__list" role="list" aria-label={`${SECTION_LABELS[section]}の書き方の目安`}>
        {checks.map((check) => (
          <li key={check.key} className={`writing-check__item ${check.met ? "is-met" : ""}`} data-met={String(check.met)}>
            <span className="writing-check__mark" aria-hidden="true">
              {check.met ? "✓" : "・"}
            </span>
            {check.label}
            <span className="sr-only">{check.met ? "（書かれている）" : "（まだ）"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Guide({ section }: { section: SectionKey }) {
  const guide = WRITING_GUIDES[section];
  return (
    <details className={`writing-guide writing-guide--${section}`}>
      <summary className="writing-guide__summary">書き方の例</summary>
      <div className="writing-guide__body">
        <p className="writing-guide__purpose">{guide.purpose}</p>
        <p className="writing-guide__points">入れたいこと：{guide.points.join("／")}</p>
        <dl className="writing-guide__examples">
          <div className="writing-guide__example is-good">
            <dt>良い例</dt>
            <dd>{guide.good}</dd>
          </div>
          <div className="writing-guide__example is-weak">
            <dt>弱い例</dt>
            <dd>
              {guide.weak}
              <span className="writing-guide__why">{guide.weakWhy}</span>
            </dd>
          </div>
        </dl>
      </div>
    </details>
  );
}

/**
 * 「書き方の例」を行の先頭に置く。開け閉めしても、打ち始めて目安が出ても、「書き方の例」の位置は動かない
 * （開くと例は下に広がり、目安はその下に回る）。
 */
export function WritingAid({ section, value, metricNames = [] }: WritingAidProps) {
  return (
    <div className="writing-aid">
      <Guide section={section} />
      <Checklist section={section} value={value} metricNames={metricNames} />
    </div>
  );
}
