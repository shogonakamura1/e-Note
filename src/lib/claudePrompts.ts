/**
 * Claude に送る本文を組み立てる。純粋関数のみ。
 *
 * 「人間の欄（問い・予測・予測とのズレ・考察・判断理由）は書かない」という決まりは、
 * 画面から外せないようにバックエンドが固定の指示として付ける（src-tauri/src/claude.rs）。
 * ここでは、頼む内容ごとの具体的な指示だけを書く。
 */
import type { ExperimentNode } from "./types";

function nodePath(node: ExperimentNode): string {
  return `nodes/${node.dirName}/`;
}

/** 結果サマリ（summary.md の本文）の下書きを頼む。事実だけ。解釈と予測との比較は人間が書く。 */
export function summaryPrompt(node: ExperimentNode, base: ExperimentNode | null): string {
  const dir = nodePath(node);
  const lines = [
    `${dir} の実験結果のサマリ（summary.md の本文）を書いてください。`,
    "",
    "読むもの：",
    `- ${dir}runs/*/metrics.json（run ごとの指標）`,
    `- ${dir}runs/*/outputs/（あれば。生成物の傾向を見る）`,
    `- ${dir}figures/ のファイル名、${dir}config.yaml`,
  ];
  if (base !== null) {
    lines.push(`- 親 ${base.id} の結果：${nodePath(base)}runs/*/metrics.json（差を事実として書くため）`);
  }
  lines.push(
    "",
    "書くこと：事実だけ。",
    "- 指標ごとの平均・標準偏差・run 数と、run ごとの値",
    "- 目立つ外れ値や、run によって違う点",
  );
  if (base !== null) lines.push(`- 親 ${base.id} との差（数字で）`);
  lines.push(
    "",
    "書かないこと：解釈、原因の推測、予測との比較、次にやること（これらは人間が「予測とのズレ」「考察」に書く）。",
    "",
    "出力：summary.md にそのまま入れる Markdown の本文だけ。見出しは「## 結果サマリ」から始める。前置きや説明は書かない。",
  );
  return lines.join("\n");
}

/** 判断理由（人間が書いた）に沿って config.yaml を書き換えた案を頼む。 */
export function configPrompt(node: ExperimentNode, base: ExperimentNode | null): string {
  const dir = nodePath(node);
  const rationale = (node.meta.rationale ?? "").trim();
  const lines = [
    `${dir}config.yaml を、次の判断に沿って書き換えた案を作ってください。`,
    "",
    `次の判断（人間が書いた）：「${rationale}」`,
    "",
    `いまの設定：${dir}config.yaml を読んでください。`,
  ];
  if (base !== null) lines.push(`比べる相手（親 ${base.id}）：${nodePath(base)}config.yaml`);
  lines.push(
    "",
    "決まり：",
    "- 変えるキーはできるだけ 1 つにする（対照実験。どれが効いたか切り分けられるように）",
    "- 判断に書かれていないキーは変えない。env の下は変えない",
    "- キーの順序とコメントは保つ",
    "- 判断から値が決められないときは、変えずにその旨を書く",
    "",
    "出力：書き換えた config.yaml の全体を ```yaml のコードブロック 1 つで。そのあとに、変えたキーとその理由を 1〜3 行で。",
  );
  return lines.join("\n");
}

/** 自由な質問。カードを開いていれば、そのノードを手がかりとして添える。 */
export function askPrompt(question: string, context: ExperimentNode | null): string {
  const q = question.trim();
  if (context === null) return q;
  return `（いま開いているノード：${nodePath(context)}「${context.meta.title}」。質問がこのノードについてなら、ここのファイルを読んでください）\n\n${q}`;
}
