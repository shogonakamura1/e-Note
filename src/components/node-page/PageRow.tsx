/** ページの 1 行：左に欄の名前、右に中身。ノートの罫に沿った 2 段組。 */
import { useId } from "react";
import type { ReactNode } from "react";

export interface PageRowProps {
  label: ReactNode;
  /** 欄の名前の下に添える小さな説明。 */
  note?: ReactNode;
  /** pen: 人間が書く欄 / slip: 機械が書く欄（印字紙） */
  voice: "pen" | "slip" | "tool";
  children: ReactNode;
  className?: string;
  /** label 要素の for。テキスト欄に直接ラベルを付けるとき。 */
  htmlFor?: string;
  /** 欄の操作（種類・消す・下に欄を足す）。触れたときだけ見える。 */
  tools?: ReactNode;
}

export function PageRow({ label, note, voice, children, className, htmlFor, tools }: PageRowProps) {
  const id = useId();
  return (
    <section className={`page-row page-row--${voice} ${className ?? ""}`} aria-labelledby={id}>
      <div className="page-row__label">
        <h3 id={id} className="page-row__title">
          {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
        </h3>
        {note ? <p className="page-row__note">{note}</p> : null}
        {tools ? <div className="page-row__tools">{tools}</div> : null}
      </div>
      <div className="page-row__body">{children}</div>
    </section>
  );
}
