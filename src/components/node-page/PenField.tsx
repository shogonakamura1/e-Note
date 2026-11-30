/**
 * 人間が書く欄（ペンの声）。方眼紙に直接書く素の textarea。枠で囲まない。
 * 下書き・自動保存・外部変更の扱いは useDraftField（docs/architecture.md 6.7）。
 *
 * - 保存に失敗して未保存のままなら、欄のそばに「未保存」の印（押すと再試行）。朱は使わない
 * - 打っている最中に読み取り専用になったら（予測のロック）、保存は送らず、
 *   間に合わなかった入力を薄く残す（選択してコピーできる）
 */
import type { ReactNode } from "react";
import { useDraftField } from "../../hooks/useDraftField";
import { sameText } from "../../state/draftMachine";
import { AutoTextarea } from "../ui/AutoTextarea";
import { ConflictNotice } from "./ConflictNotice";
import { useStashTarget } from "./nodePageContext";
import { OrphanNotes } from "./OrphanNotes";

export interface PenFieldProps {
  fieldId: string;
  /** 欄の名前。読み上げと「保存されていません」の知らせに使う。 */
  label: string;
  remote: string;
  onSave: (value: string) => Promise<void>;
  placeholder?: string;
  /** 読み取り専用で見せる（予測ロック後など）。 */
  readOnly?: boolean;
  minRows?: number;
  size?: "body" | "lead";
  /** 欄の右に重ねるもの（日付印など）。 */
  aside?: ReactNode;
  /** 欄の下の小さな説明。 */
  hint?: ReactNode;
  /** 欄のいちばん下に置くもの。いま欄に見えている文（打っている途中の下書きを含む）を受け取る。 */
  below?: (value: string) => ReactNode;
}

interface LateInputProps {
  text: string;
}

/** ロックに間に合わなかった入力。保存はされていない。 */
function LateInput({ text }: LateInputProps) {
  return (
    <div className="late-input" role="note" aria-label="ロックに間に合わなかった入力">
      <p className="late-input__label">
        ロックに間に合わなかった入力（保存されていません。残したいときは選択してコピーし、予測とのズレや考察に写してください）
      </p>
      <p className="late-input__text">{text}</p>
    </div>
  );
}

interface UnsavedMarkProps {
  onRetry: () => void;
  saving: boolean;
}

function UnsavedMark({ onRetry, saving }: UnsavedMarkProps) {
  return (
    <button type="button" className="unsaved-mark" onClick={onRetry} disabled={saving} title="保存に失敗しました。押すともう一度保存します">
      <span className="unsaved-mark__dot" aria-hidden="true" />
      未保存
      <span className="unsaved-mark__action">{saving ? "保存中…" : "もう一度保存する"}</span>
    </button>
  );
}

export function PenField(props: PenFieldProps) {
  const { fieldId, label, remote, onSave, placeholder, readOnly = false, minRows = 1, size = "body", aside, hint, below } = props;
  const field = useDraftField({ remote, save: onSave, label, disabled: readOnly, stashAs: useStashTarget(fieldId) });
  const shown = readOnly ? remote : field.value;
  const isEmpty = shown.trim() === "";
  const late = readOnly && !sameText(field.value, remote) ? field.value : null;

  return (
    <div className={`pen-field pen-field--${size} ${readOnly ? "is-readonly" : ""} ${isEmpty ? "is-empty" : ""}`}>
      {readOnly ? (
        <div
          id={fieldId}
          className="pen-text"
          role="textbox"
          aria-multiline="true"
          aria-readonly="true"
          aria-label={label}
          tabIndex={0}
        >
          {remote.trim() === "" ? <span className="pen-text__blank">（書かれていません）</span> : remote}
        </div>
      ) : (
        <AutoTextarea
          id={fieldId}
          className="pen-input"
          aria-label={label}
          placeholder={placeholder}
          minRows={minRows}
          spellCheck={false}
          {...field.inputProps}
        />
      )}
      {aside ? <div className="pen-field__aside">{aside}</div> : null}
      {!readOnly && field.failed && field.dirty ? <UnsavedMark onRetry={() => void field.flush()} saving={field.saving} /> : null}
      {field.conflict !== null && !readOnly ? (
        <ConflictNotice external={field.conflict} onAccept={field.acceptRemote} onKeepMine={field.keepMine} />
      ) : null}
      {late !== null && late.trim() !== "" ? <LateInput text={late} /> : null}
      <OrphanNotes field={fieldId} />
      {hint ? <p className="pen-field__hint">{hint}</p> : null}
      {below ? below(shown) : null}
    </div>
  );
}
