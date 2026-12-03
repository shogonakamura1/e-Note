/**
 * 欄の見出しの下に出す操作：中身の種類（条件・結果だけ）、消す（消せる欄だけ）、下に欄を足す。
 * 触れたとき（hover / フォーカス）だけ見える。欄の名前を入れているあいだは出したまま。
 */
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import type { NodeLayout } from "../../../lib/types";
import { isCommitEnter, isComposingKey } from "../../ui/keys";
import { addRowBelow, canHide, hideRow, labelError, setKind } from "./layoutEdit";

export interface RowToolsProps {
  row: string;
  layout: NodeLayout;
  /** 足した欄の今の中身（空なら「消す」で並びから取り除く）。決まった欄は空文字でよい。 */
  content: string;
  onChange: (layout: NodeLayout) => void;
}

interface AddRowProps {
  layout: NodeLayout;
  onAdd: (label: string) => void;
  onCancel: () => void;
}

function AddRow({ layout, onAdd, onCancel }: AddRowProps) {
  const [label, setLabel] = useState("");
  const [tried, setTried] = useState(false);
  const id = useId();
  const error = labelError(layout, label);
  const submit = () => {
    setTried(true);
    if (error === null) onAdd(label.trim());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(event)) return;
    if (isCommitEnter(event)) {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };
  return (
    <div className="row-tools__add">
      <label className="sr-only" htmlFor={id}>
        足す欄の名前
      </label>
      <input
        id={id}
        className="tool-input row-tools__input"
        value={label}
        placeholder="欄の名前"
        autoFocus
        aria-invalid={tried && error !== null}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {tried && error ? <p className="field-error row-tools__error">{error}</p> : null}
      <div className="row-tools__actions">
        <button type="button" className="row-tools__btn" onClick={onCancel}>
          やめる
        </button>
        <button type="button" className="row-tools__btn is-primary" onClick={submit}>
          足す
        </button>
      </div>
    </div>
  );
}

export function RowTools({ row, layout, content, onChange }: RowToolsProps) {
  const [adding, setAdding] = useState(false);
  return (
    <div className={`row-tools ${adding ? "is-active" : ""}`}>
      {row === "conditions" ? (
        <select
          className="row-tools__kind"
          aria-label="条件の種類"
          value={layout.kinds.conditions}
          onChange={(e) => onChange(setKind(layout, "conditions", e.target.value === "text" ? "text" : "config"))}
        >
          <option value="config">条件の差分</option>
          <option value="text">テキスト</option>
        </select>
      ) : null}
      {row === "results" ? (
        <select
          className="row-tools__kind"
          aria-label="結果の種類"
          value={layout.kinds.results}
          onChange={(e) => onChange(setKind(layout, "results", e.target.value === "text" ? "text" : "runs"))}
        >
          <option value="runs">数値の結果</option>
          <option value="text">テキスト</option>
        </select>
      ) : null}
      {canHide(row) ? (
        <button type="button" className="row-tools__btn" onClick={() => onChange(hideRow(layout, row, content))}>
          消す
        </button>
      ) : null}
      {adding ? (
        <AddRow
          layout={layout}
          onCancel={() => setAdding(false)}
          onAdd={(label) => {
            setAdding(false);
            onChange(addRowBelow(layout, row, label));
          }}
        />
      ) : (
        <button type="button" className="row-tools__btn" onClick={() => setAdding(true)}>
          下に欄を足す
        </button>
      )}
    </div>
  );
}
