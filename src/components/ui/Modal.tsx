/**
 * モーダル。ネイティブの <dialog>（showModal）で背面を操作不能にし、Tab をダイアログ内で巡回させる。
 * Esc で閉じ、閉じたら開く前にフォーカスがあった要素へ戻す。
 */
import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { isComposingKey } from "./keys";

export interface ModalProps {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** brake: ゲートなどブレーキの場面（朱の縁取り）。 */
  tone?: "plain" | "brake";
  size?: "md" | "lg";
  /** 見出しの上に添える小さな文字（例: ノード id）。 */
  eyebrow?: ReactNode;
  /** 閉じたあとに戻すフォーカスを自分で決めるとき false。 */
  restoreFocus?: boolean;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

export function Modal({ title, onClose, children, tone = "plain", size = "md", eyebrow, restoreFocus = true }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // 変換中の Esc は変換の取り消し。モーダルを閉じて入力を消さない
  const composingRef = useRef(false);
  const imeEscRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    const auto = dialog.querySelector<HTMLElement>("[data-autofocus]") ?? focusables(dialog)[0];
    auto?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (restoreFocus && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [restoreFocus]);

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Escape") {
      imeEscRef.current = composingRef.current || isComposingKey(event);
      if (imeEscRef.current) event.preventDefault();
      return;
    }
    if (event.key !== "Tab" || !ref.current) return;
    const items = focusables(ref.current);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <dialog
      ref={ref}
      className={`modal modal--${tone} modal--${size}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        const duringIme = imeEscRef.current || composingRef.current;
        imeEscRef.current = false;
        if (!duringIme) onCloseRef.current();
      }}
      onKeyDown={onKeyDown}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={() => {
        // 確定直後の keydown（WKWebView では isComposing が false のことがある）まで少し待つ
        window.setTimeout(() => {
          composingRef.current = false;
        }, 0);
      }}
    >
      <div className="modal__sheet">
        <header className="modal__header">
          {eyebrow ? <p className="modal__eyebrow">{eyebrow}</p> : null}
          <h2 id={titleId} className="modal__title">
            {title}
          </h2>
          <button type="button" className="modal__close" aria-label="閉じる" onClick={() => onCloseRef.current()}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </dialog>
  );
}
