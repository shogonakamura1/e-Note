import type { KeyboardEvent } from "react";

/**
 * 変換中の Enter か。WKWebView は変換確定の Enter で isComposing が false になることがあるので
 * keyCode 229 も見る（docs/architecture.md 6.7）。true のときは何もしない。
 */
export function isComposingKey(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

/** 変換中でない Enter（Shift なし）。 */
export function isCommitEnter(event: KeyboardEvent): boolean {
  return event.key === "Enter" && !event.shiftKey && !isComposingKey(event);
}
