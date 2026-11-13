/** 長文の値の行 diff（文字単位の強調つき）。行の組み立ては src/lib/configDiff の lines をそのまま使う。 */
import type { DiffLine } from "../../lib/configDiff";

export interface LineDiffProps {
  lines: readonly DiffLine[];
}

const SIGN: Record<DiffLine["kind"], string> = { added: "+", removed: "−", context: " " };

export function LineDiff({ lines }: LineDiffProps) {
  return (
    <ol className="line-diff">
      {lines.map((line, i) => (
        <li key={i} className={`line-diff__line line-diff__line--${line.kind}`}>
          <span className="line-diff__sign" aria-hidden="true">
            {SIGN[line.kind]}
          </span>
          <span className="sr-only">{line.kind === "added" ? "追加行" : line.kind === "removed" ? "削除行" : ""}</span>
          <span className="line-diff__text">
            {line.segments
              ? line.segments.map((seg, j) =>
                  seg.changed ? (
                    <mark key={j} className="line-diff__mark">
                      {seg.text}
                    </mark>
                  ) : (
                    <span key={j}>{seg.text}</span>
                  ),
                )
              : line.text || " "}
          </span>
        </li>
      ))}
    </ol>
  );
}
