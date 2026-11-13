/** 角印。「予測なし」「後付け」「ロック後に変更」。朱は予測ロックにまつわる印だけに使う。 */

export interface CornerStampProps {
  /** 1 行ずつの文字。例: ["予測", "なし"] */
  lines: readonly string[];
  title: string;
  fresh?: boolean;
  onPressed?: () => void;
}

export function CornerStamp({ lines, title, fresh = false, onPressed }: CornerStampProps) {
  return (
    <span
      className={`corner-stamp ${fresh ? "is-fresh" : ""}`}
      role="img"
      aria-label={lines.join("")}
      title={title}
      onAnimationEnd={onPressed}
    >
      {lines.map((line) => (
        <span key={line} className="corner-stamp__line">
          {line}
        </span>
      ))}
    </span>
  );
}
