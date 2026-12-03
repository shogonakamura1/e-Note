/**
 * やり取りの 1 回分：頼んだこと（人）→ 読んだもの → 答え（Claude。印字紙）→ 下書きの保存。
 * 答えは AI が書いたものなので、人が書く欄（ペン）とは素材を変えて見せる。
 */
import { withoutYamlBlock, type ClaudeTurn } from "../../lib/claudeTranscript";
import type { ExperimentNode } from "../../lib/types";
import { InertMarkdown } from "../ui/InertMarkdown";
import { DraftActions } from "./DraftActions";

export interface TurnViewProps {
  turn: ClaudeTurn;
  node: ExperimentNode | null;
}

const KIND_LABEL: Record<ClaudeTurn["mode"], string> = {
  ask: "質問",
  summary: "下書き：結果サマリ",
  config: "下書き：条件の変更案",
  runNotes: "下書き：実行の記録",
};

function answerText(turn: ClaudeTurn): string {
  return turn.mode === "config" && turn.status === "done" ? withoutYamlBlock(turn.text) : turn.text;
}

export function TurnView({ turn, node }: TurnViewProps) {
  const text = answerText(turn);
  return (
    <li className={`claude-turn claude-turn--${turn.mode} is-${turn.status}`}>
      <div className="claude-turn__ask">
        <span className="claude-turn__kind">{KIND_LABEL[turn.mode]}</span>
        <p className="claude-turn__label">{turn.label}</p>
      </div>
      {turn.tools.length > 0 ? (
        <details className="claude-turn__tools">
          <summary>読んだもの {turn.tools.length} 件</summary>
          <ul>
            {turn.tools.map((tool, i) => (
              <li key={i}>
                <span className="claude-turn__tool-name">{tool.name}</span> {tool.detail}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="claude-turn__answer" aria-live={turn.status === "running" ? "polite" : undefined}>
        {text.trim() !== "" ? (
          <InertMarkdown className="markdown claude-turn__markdown">{text}</InertMarkdown>
        ) : turn.status === "running" ? (
          <p className="claude-turn__waiting">Claude が読んでいます…</p>
        ) : null}
        {turn.status === "failed" ? <p className="claude-turn__error">{turn.error}</p> : null}
      </div>
      <DraftActions turn={turn} node={node} />
    </li>
  );
}
