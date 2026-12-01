/**
 * ノードのタイトル（その場で編集）。Enter で確定、Esc で戻す。変換中の Enter では何もしない。
 * 長いタイトルは切らずに折り返して全部見せる（textarea で高さを内容に合わせる）。改行は入れられないので、
 * 貼り付けなどで入った改行は空白にする。空はバックエンドが拒否するので、その場合は元に戻す。
 */
import { useRef } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import { useDraftField } from "../../hooks/useDraftField";
import { AutoTextarea } from "../ui/AutoTextarea";
import { isCommitEnter, isComposingKey } from "../ui/keys";
import { useStashTarget } from "./nodePageContext";

export interface TitleInputProps {
  title: string;
  onSave: (title: string) => Promise<void>;
}

export function TitleInput({ title, onSave }: TitleInputProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // 1 行の短い欄なので、打っている途中では保存せず、確定（Enter・フォーカスを外す）で保存する
  const field = useDraftField({
    remote: title,
    save: onSave,
    autosave: false,
    label: "タイトル",
    stashAs: useStashTarget("title"),
  });

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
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
    <AutoTextarea
      ref={ref}
      className="title-input"
      aria-label="タイトル"
      spellCheck={false}
      maxLength={120}
      {...field.inputProps}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
        const el = event.target;
        if (/[\r\n]/.test(el.value)) el.value = el.value.replace(/[\r\n]+/g, " ");
        field.inputProps.onChange(event);
      }}
      onBlur={() => {
        if (field.composing) return;
        if (field.value.trim() === "") field.discard();
        else void field.flush();
      }}
      onKeyDown={onKeyDown}
    />
  );
}
