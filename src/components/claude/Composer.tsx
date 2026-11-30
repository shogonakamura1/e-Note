/**
 * 自由な質問の入力欄。IME を壊さないよう素の textarea。
 * Enter で聞く・Shift+Enter で改行・Esc で中断（Esc はパネル全体で受ける。ClaudePanel）。
 * 変換中の Enter・Esc は変換に使うので何もしない（docs/architecture.md 6.7）。
 */
import { useState } from "react";
import type { KeyboardEvent } from "react";
import type { ExperimentNode } from "../../lib/types";
import { askClaude, cancelClaude, newConversation } from "../../state/claudeStore";
import { AutoTextarea } from "../ui/AutoTextarea";

export interface ComposerProps {
  root: string;
  context: ExperimentNode | null;
  running: boolean;
  disabled: boolean;
  /** 続いている会話があるか（「新しい会話」を出すかどうか）。 */
  hasConversation: boolean;
}

export function isComposing(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

export function Composer({ root, context, running, disabled, hasConversation }: ComposerProps) {
  const [text, setText] = useState("");
  const canSend = !running && !disabled && text.trim() !== "";
  const send = () => {
    if (!canSend) return;
    const question = text;
    setText("");
    void askClaude(root, question, context);
  };

  return (
    <form
      className="claude-composer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label className="sr-only" htmlFor="claude-question">
        Claude に聞く
      </label>
      <AutoTextarea
        id="claude-question"
        className="claude-composer__input"
        value={text}
        minRows={2}
        disabled={disabled}
        placeholder={context ? `${context.id} やプロジェクトについて聞く（考察の代筆はしません）` : "プロジェクトについて聞く（考察の代筆はしません）"}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // Enter で聞く・Shift+Enter で改行（変換中の Enter は変換の確定に使うので何もしない）
          if (event.key === "Enter" && !event.shiftKey && !isComposing(event)) {
            event.preventDefault();
            send();
          }
        }}
      />
      <div className="claude-composer__row">
        {hasConversation && !running ? (
          <button type="button" className="btn btn--quiet btn--small" onClick={() => newConversation(root)}>
            新しい会話
          </button>
        ) : (
          <span />
        )}
        <span className="claude-composer__keys">{running ? "Esc で中断" : "Enter で聞く・Shift+Enter で改行"}</span>
        {running ? (
          <button type="button" className="btn btn--small" onClick={() => void cancelClaude()}>
            中止
          </button>
        ) : (
          <button type="submit" className="btn btn--primary btn--small" disabled={!canSend}>
            聞く
          </button>
        )}
      </div>
    </form>
  );
}
