/**
 * 上部バーのボタンから開く一覧。外側のクリックと Esc で閉じ、閉じたらボタンにフォーカスを戻す。
 */
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

export interface PopoverProps {
  /** ボタンの中身。 */
  label: ReactNode;
  buttonClassName?: string;
  /** 読み上げ用のボタン名（label が数字だけのときなど）。 */
  ariaLabel?: string;
  align?: "start" | "end";
  panelClassName?: string;
  children: (close: () => void) => ReactNode;
}

export function Popover({ label, buttonClassName, ariaLabel, align = "start", panelClassName, children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    const first = rootRef.current?.querySelector<HTMLElement>(".popover__panel button, .popover__panel a");
    first?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
  };

  return (
    <div className="popover" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </button>
      {open ? (
        <div id={panelId} className={`popover__panel popover__panel--${align} ${panelClassName ?? ""}`}>
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}
