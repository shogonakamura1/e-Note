/**
 * 欄の中のブロック（2026-12-03）。欄（判断・問い・予測・条件・結果・予測とのズレ・考察）はいつもあり、
 * 中身はブロックとして足す・消す。消すのはブロックの右上の ×（中身のある文章は一度たずねる）。
 * 欄の名前の下には何も出さない。
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { hideRevealed, revealAndFocus, useRevealed } from "../../../state/revealStore";
import { useNodePageInfo } from "../nodePageContext";

export interface RemoveButtonProps {
  /** 読み上げ用のブロックの名前（例：「問いの文章」）。 */
  label: string;
  /** 消すと中身が失われる（文章がある）なら、一度たずねる。 */
  confirm: boolean;
  onRemove: () => void;
}

export function RemoveButton({ label, confirm, onRemove }: RemoveButtonProps) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <span className="block__confirm" role="group" aria-label={`${label}を消すか`}>
        消しますか？
        <button
          type="button"
          className="block__confirm-yes"
          onClick={() => {
            setAsking(false);
            onRemove();
          }}
        >
          消す
        </button>
        <button type="button" className="block__confirm-no" onClick={() => setAsking(false)}>
          やめる
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      className="block__remove"
      aria-label={`${label}を消す`}
      title="ブロックを消す"
      onClick={() => (confirm ? setAsking(true) : onRemove())}
    >
      ×
    </button>
  );
}

export interface TextBlockProps {
  label: string;
  /** 中身があるか（消すときにたずねるか）。 */
  hasContent: boolean;
  /** 消せない（予測のロック後など）なら undefined。 */
  onRemove?: () => void;
  children: ReactNode;
}

/** 文章のブロック：中身の右上に ×。 */
export function TextBlock({ label, hasContent, onRemove, children }: TextBlockProps) {
  return (
    <div className="block block--text">
      {children}
      {onRemove ? (
        <span className="block__corner">
          <RemoveButton label={label} confirm={hasContent} onRemove={onRemove} />
        </span>
      ) : null}
    </div>
  );
}

export interface BlockOption {
  value: string;
  label: string;
}

/** 文章だけを足せる欄の＋。 */
export const TEXT_BLOCK: readonly BlockOption[] = [{ value: "text", label: "テキスト" }];

export interface AddBlockProps {
  /** 欄の名前（読み上げ用）。 */
  label: string;
  /** 欄のキー（テスト用の印）。 */
  row: string;
  /** 足せるブロック。1 つなら押すとすぐ足す。 */
  options: readonly BlockOption[];
  onAdd: (value: string) => void;
}

/** ＋：その欄にまだ無いブロックを足す。 */
export function AddBlock({ label, row, options, onAdd }: AddBlockProps) {
  const [open, setOpen] = useState(false);
  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <div className="add-block">
        <button type="button" className="add-block__plus" data-add-block={row} aria-label={`${label}に${options[0].label}を足す`} onClick={() => onAdd(options[0].value)}>
          ＋
        </button>
      </div>
    );
  }
  return (
    <div className="add-block">
      <button type="button" className="add-block__plus" data-add-block={row} aria-label={`${label}にブロックを足す`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        ＋
      </button>
      {open ? (
        <span className="add-block__menu" role="group" aria-label={`${label}に足すブロック`}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              className="add-block__option"
              onClick={() => {
                setOpen(false);
                onAdd(o.value);
              }}
            >
              {o.label}
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}

/** 文章のブロックを出すか（中身がある・＋で出した）と、出す・外す処理。 */
export function useTextBlock(row: string, fieldId: string, content: string): { show: boolean; reveal: () => void; hide: () => void } {
  const info = useNodePageInfo();
  const revealed = useRevealed(info?.root ?? "", info?.nodeId ?? "", row);
  return {
    show: info === null || content.trim() !== "" || revealed,
    reveal: () => {
      if (info) revealAndFocus(info.root, info.nodeId, row, fieldId);
    },
    hide: () => {
      if (info) hideRevealed(info.root, info.nodeId, row);
    },
  };
}
