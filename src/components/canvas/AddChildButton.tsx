/**
 * カードの右端（子が並ぶ側）の「＋」（docs/architecture.md 6.4・6.6）。
 * - experiment のカード：小さなメニューで「実験を作る」（ゲートあり）／「issue を書く」（ゲートなし）
 * - issue のカード：直接「この issue から実験を作る」（ゲートは issue の親の実験）
 * - 出発点のカード：直接「実験を作る」（ゲートなし。出発点の下に issue は作らない）
 *
 * 閉じたカードは <button> なので入れ子にせず、カードの兄弟として置く。キャンバスのパンやカードを開くクリックと
 * 取り合わないよう nodrag / nopan / nowheel を付ける。朱は使わない（ゲートがある親でも、＋自体はブレーキの色にしない）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { NodeType } from "../../lib/types";
import { startCreateExperiment, startWriteIssue, useCreateFlowStore } from "../../state/createFlowStore";

export interface AddChildButtonProps {
  nodeId: string;
  nodeType: NodeType;
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

interface AddMenuProps {
  nodeId: string;
  onClose: (restoreFocus: boolean) => void;
}

/** 「実験を作る」「issue を書く」。↑↓ で移動、Esc で閉じて＋へ戻る、外を押すと閉じる。 */
function AddMenu({ nodeId, onClose }: AddMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.parentElement?.contains(event.target as Node)) onClose(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = items[(i + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
      next?.focus({ preventScroll: true });
    }
  };

  // ＋へフォーカスを戻してから始める（作成の流れを閉じたら＋へ戻るように）
  const choose = (start: () => Promise<void>) => {
    onClose(true);
    void start();
  };

  return (
    <div ref={ref} className="add-menu nodrag nopan nowheel" role="menu" aria-label={`${nodeId} に追加`} onKeyDown={onKeyDown}>
      <button type="button" role="menuitem" className="add-menu__item" onClick={() => choose(() => startCreateExperiment(nodeId))}>
        <span className="add-menu__label">実験を作る</span>
        <span className="add-menu__note">この結果を見て次の実験へ</span>
      </button>
      <button type="button" role="menuitem" className="add-menu__item" onClick={() => choose(() => startWriteIssue(nodeId))}>
        <span className="add-menu__label">issue を書く</span>
        <span className="add-menu__note">やりたいこと・疑問を書き留める</span>
      </button>
    </div>
  );
}

export function AddChildButton({ nodeId, nodeType }: AddChildButtonProps) {
  const preparing = useCreateFlowStore((s) => s.preparing);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // issue と出発点の＋はメニューを出さず、そのまま実験を作る
  const direct = nodeType === "issue" || nodeType === "start";
  const label = direct ? `${nodeId} から実験を作る` : `${nodeId} に追加`;

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className={`add-child-wrap ${open ? "is-open" : ""}`}>
      <button
        ref={buttonRef}
        type="button"
        className="add-child nodrag nopan"
        aria-label={label}
        title={label}
        aria-haspopup={direct ? undefined : "menu"}
        aria-expanded={direct ? undefined : open}
        data-add-child={nodeId}
        disabled={preparing}
        onClick={(event) => {
          event.stopPropagation();
          // 開く前に、いまの＋をフォーカスしておく（作成の流れを閉じたらここへ戻る）
          buttonRef.current?.focus({ preventScroll: true });
          if (direct) void startCreateExperiment(nodeId);
          else setOpen((v) => !v);
        }}
      >
        <PlusIcon />
      </button>
      {open ? <AddMenu nodeId={nodeId} onClose={close} /> : null}
    </div>
  );
}
