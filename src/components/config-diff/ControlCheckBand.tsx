/**
 * 対照チェック。変更キーが閾値以上のとき。理由が無ければ注意帯＋理由の入力欄、理由があれば静かに表示（編集可）。
 * 理由が保存されて見た目が切り替わっても、入力中のフォーカスが外れないよう同じ textarea を使い続ける。
 */
import type { ConfigDiffResult } from "../../lib/configDiff";
import { PenField } from "../node-page/PenField";

export interface ControlCheckBandProps {
  diff: ConfigDiffResult;
  reason: string | null;
  onSave: (value: string) => Promise<void>;
}

const FIELD_ID = "field-diff-override";

export function ControlCheckBand({ diff, reason, onSave }: ControlCheckBandProps) {
  const hasReason = reason !== null && reason.trim() !== "";
  const n = diff.countedChangeCount;
  return (
    <section className={`control-band ${hasReason ? "is-settled" : "is-open"}`} aria-label="対照チェック">
      <p className="control-band__head">
        {hasReason ? (
          <>変更キー {n} 個で進める理由</>
        ) : (
          <>
            変更キーが {n} 個あります。1 つずつ変えないと、どれが効いたか切り分けられません。
            {diff.envChangeCount > 0 ? <span className="control-band__env">うち {diff.envChangeCount} 個は環境の差分です。</span> : null}
          </>
        )}
      </p>
      <label className="control-band__label" htmlFor={FIELD_ID}>
        {hasReason ? "理由（編集できます）" : "それでも進める理由"}
      </label>
      <PenField
        fieldId={FIELD_ID}
        label="変更キーが多いまま進める理由"
        remote={reason ?? ""}
        onSave={onSave}
        minRows={1}
        placeholder="例：git_commit はログ出力の修正だけで、推論には影響しない"
      />
    </section>
  );
}
