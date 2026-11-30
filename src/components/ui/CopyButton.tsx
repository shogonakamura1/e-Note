/** 本文をクリップボードへ写す。使えない環境では本文を選択状態にして、⌘C で写せるようにする。 */
import { useState } from "react";
import { reportError } from "../../state/toastStore";

export interface CopyButtonProps {
  text: string;
}

export function CopyButton({ text }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      reportError(new Error("クリップボードに写せませんでした。本文を選択して ⌘C で写してください。"));
    }
  };
  return (
    <button type="button" className="btn btn--quiet btn--small" onClick={() => void copy()}>
      {copied ? "写しました" : "コピー"}
    </button>
  );
}
