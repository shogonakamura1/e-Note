/**
 * ノードのタイトル（その場で編集）。Enter で確定、Esc で戻す。変換中の Enter では何もしない。
 * 空・改行入りはバックエンドが拒否するので、その場合はトーストを出して元に戻す。
 */
import { useRef } from "react";
import type { KeyboardEvent } from "react";
import { useDraftField } from "../../hooks/useDraftField";
import { isCommitEnter, isComposingKey } from "../ui/keys";
import { useStashTarget } from "./nodePageContext";

export interface TitleInputProps {
  title: string;
  onSave: (title: string) => Promise<void>;
}

export function TitleInput({ title, onSave }: TitleInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  // 1 行の短い欄なので、打っている途中では保存せず、確定（Enter・フォーカスを外す）で保存する
  const field = useDraftField({
    remote: title,
    save: onSave,
    autosave: false,
    label: "タイトル",
    stashAs: useStashTarget("title"),
  });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingKey(event)) return;
    if (isCommitEnter(event)) {
      event.preventDefault();
      ref.current?.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      field.discard();
    }
  };

  return (
    <input
      ref={ref}
      className="title-input"
      aria-label="タイトル"
      spellCheck={false}
      maxLength={120}
      {...field.inputProps}
      onBlur={() => {
        if (field.composing) return;
        if (field.value.trim() === "") field.discard();
        else void field.flush();
      }}
      onKeyDown={onKeyDown}
    />
  );
}
