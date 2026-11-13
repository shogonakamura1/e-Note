/**
 * 予測ロックの日付印（データ印）。上段「予測」、中段に日付、下段「確定」。
 * fresh のときだけ、押される動きを 1 回入れる（prefers-reduced-motion では動かない。CSS 側）。
 */
import { useId } from "react";
import { formatDateTime, formatStampDate } from "../../ui/format";

export interface DateStampProps {
  lockedAt: string | null;
  fresh?: boolean;
  onPressed?: () => void;
}

export function DateStamp({ lockedAt, fresh = false, onPressed }: DateStampProps) {
  const filterId = `stamp-ink-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <span
      className={`date-stamp ${fresh ? "is-fresh" : ""}`}
      role="img"
      aria-label={`予測確定 ${formatDateTime(lockedAt)}`}
      title={`予測は ${formatDateTime(lockedAt)} にロックされました`}
      onAnimationEnd={onPressed}
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
        <defs>
          <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.8" result="rough" />
            <feTurbulence type="fractalNoise" baseFrequency="2.2" numOctaves="1" seed="3" result="speck" />
            <feColorMatrix in="speck" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.75" result="mask" />
            <feComposite in="rough" in2="mask" operator="in" />
          </filter>
        </defs>
        <g filter={`url(#${filterId})`} className="date-stamp__ink">
          <circle cx="50" cy="50" r="45.5" fill="none" strokeWidth="3.2" />
          <line x1="7.5" y1="36" x2="92.5" y2="36" strokeWidth="1.8" />
          <line x1="7.5" y1="64" x2="92.5" y2="64" strokeWidth="1.8" />
          <text x="50" y="30" className="date-stamp__word">
            予測
          </text>
          <text x="50" y="55.5" className="date-stamp__date">
            {formatStampDate(lockedAt)}
          </text>
          <text x="50" y="85" className="date-stamp__word">
            確定
          </text>
        </g>
      </svg>
    </span>
  );
}
