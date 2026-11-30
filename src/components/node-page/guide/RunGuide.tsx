/**
 * 「実行のしかた」：結果がまだの実験で、自分の実験コードをこのノードにつなぐための文面を出す（コピーして使う）。
 * 文面は src/lib/runGuide.ts。プロジェクトにまだ結果が 1 つも無いとき（初めて使うとき）は開いた状態で出す。
 */
import { useMemo, useState } from "react";
import { buildRunGuide, type RunGuideInput } from "../../../lib/runGuide";
import type { ExperimentsMdState } from "../../../lib/types";
import { CopyButton } from "../../ui/CopyButton";

export interface RunGuideProps extends RunGuideInput {
  experimentsMd: ExperimentsMdState;
  defaultOpen: boolean;
}

interface SnippetProps {
  title: string;
  note: string;
  code: string;
  /** 文章（頼み方）は折り返す。コードは折り返さず、欄の中で横にスクロールする。 */
  wrap?: boolean;
}

function Snippet({ title, note, code, wrap = false }: SnippetProps) {
  return (
    <section className="run-guide__snippet">
      <div className="run-guide__head">
        <h4 className="run-guide__title">{title}</h4>
        <CopyButton text={code} />
      </div>
      <p className="run-guide__note">{note}</p>
      <pre className={`run-guide__code ${wrap ? "run-guide__code--wrap" : ""}`}>
        <code>{code}</code>
      </pre>
    </section>
  );
}

export function RunGuide({ experimentsMd, defaultOpen, ...input }: RunGuideProps) {
  const { root, dirName, config, exampleKeys, knownMetricNames } = input;
  // 開いているかは最初の表示のときだけ決める。あとから defaultOpen が変わっても
  // （ほかのノードに最初の結果が届いたなど）、読んでいる最中のパネルを閉じない
  const [initiallyOpen] = useState(defaultOpen);
  const guide = useMemo(
    () => buildRunGuide({ root, dirName, config, exampleKeys, knownMetricNames }),
    [root, dirName, config, exampleKeys, knownMetricNames],
  );
  return (
    <details className="run-guide" open={initiallyOpen}>
      <summary className="run-guide__summary">実行のしかた（自分のコードで回す／Claude Code に頼む）</summary>
      <div className="run-guide__body">
        <Snippet
          title="1. コマンド例（seed ごとに回す）"
          note="自分の実験コードのフォルダで実行します。run.py と引数名は自分のスクリプトに合わせて書き換えてください。"
          code={guide.command}
        />
        <Snippet
          title="2. スクリプトの雛形（Python）"
          note="設定は config.yaml から読み、結果は runs/seed<N>/metrics.json に数値だけで書きます。置いた時点で予測がロックされ、結果がここに出ます。"
          code={guide.python}
        />
        <Snippet
          title="3. Claude Code に頼むとき"
          note={
            experimentsMd === "missing"
              ? "先に上部の「EXPERIMENTS.md を生成」を押してください（AI 向けの配置ルール）。"
              : "AI には結果とサマリだけを書かせます。問い・予測・考察は自分で書きます。"
          }
          code={guide.claudePrompt}
          wrap
        />
      </div>
    </details>
  );
}
