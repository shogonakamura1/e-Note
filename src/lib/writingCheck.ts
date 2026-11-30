/**
 * 人間が書く欄の「書き方の目安」。書いた文に、その欄で書いてほしい要素が含まれていそうかを言葉から見る。
 *
 * - 表示だけに使う。ゲート・ステータスには一切使わない（止めない。判定はバックエンド）
 * - 言葉の手がかりで見ているだけなので外れることがある。画面でも「目安」として出す
 * - 空欄には何も返さない（空欄では書き方の例だけを見せる）
 */
import type { SectionKey } from "./types";

export interface WritingCheck {
  key: string;
  /** 画面に出す短い名前（例：「どのくらい」）。 */
  label: string;
  met: boolean;
}

export interface WritingCheckContext {
  /** このプロジェクトで記録している指標名（runs の metrics.json のキー）。 */
  metricNames?: readonly string[];
}

interface Rule {
  key: string;
  label: string;
  test: (text: string, context: WritingCheckContext) => boolean;
}

/** 指標らしい言葉。`exact_match` のような snake_case の識別子も指標名とみなす。 */
const METRIC_WORDS =
  /精度|正解率|再現率|適合率|一致率|F1|スコア|score|accuracy|precision|recall|BLEU|ROUGE|loss|損失|誤差|トークン|token|件数|時間|速度|ばらつき|分散|標準偏差|std|[A-Za-z]+_[A-Za-z0-9_]+/i;

const DIRECTION_WORDS =
  /上が|下が|増え|増す|減|高く|低く|高ま|向上|低下|改善|悪化|良く|悪く|変わらない|変化しない|同程度|横ばい|縮ま|広が|小さく|大きく|伸び|落ち|[↑↓<>＜＞]/;

const AMOUNT_WORDS = /[0-9０-９]|倍|割|半分|ポイント|%|％/;

/**
 * 理由を示す言葉。「0.7から」「親から」のような起点の「から」は拾わないよう、
 * 用言の終わり（る・い・た・だ・す・う。「ですから」「思うから」を含む）に続く「から」だけを理由とみなす。
 */
const REASON_WORDS = /[るいただすう]から|ため|ので|なぜなら|理由|はず|根拠|原因|による|と考え|because/i;

const VERDICT_WORDS = /当た|外れ|はずれ|部分的|予測どおり|予測通り|予想どおり|予想通り|予測と(は)?(逆|違)|予想と(は)?(逆|違)|反して|一致|的中/;

const NUMBER = /[0-9０-９]/;

const WHY_WORDS =
  /[るいただすう]から|ため|ので|なぜ|原因|理由|考え|思われ|可能性|おそらく|恐らく|かもしれ|推測|仮説|によって|による|せいで|because/i;

const NEXT_WORDS = /次は|次に|今後|確かめ|検証|切り分け|試し|試す|比べ|比較し|調べ|見てみ|追加で/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 指標名は英数字の境界で区切られているときだけ一致とみなす（`em` が「emphasis」に当たらないように）。 */
function containsWord(text: string, name: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`, "i").test(text);
}

function mentionsMetric(text: string, context: WritingCheckContext): boolean {
  if (METRIC_WORDS.test(text)) return true;
  return (context.metricNames ?? []).some((name) => name !== "" && containsWord(text, name));
}

const RULES: Readonly<Record<SectionKey, readonly Rule[]>> = {
  question: [],
  prediction: [
    { key: "metric", label: "どの指標が", test: mentionsMetric },
    { key: "direction", label: "どちら向きに", test: (t) => DIRECTION_WORDS.test(t) },
    { key: "amount", label: "どのくらい", test: (t) => AMOUNT_WORDS.test(t) },
    { key: "reason", label: "なぜそう思うか", test: (t) => REASON_WORDS.test(t) },
  ],
  gap: [
    { key: "verdict", label: "当たり／外れ／部分的", test: (t) => VERDICT_WORDS.test(t) },
    { key: "numbers", label: "予測と実際の数字", test: (t) => NUMBER.test(t) },
  ],
  discussion: [
    { key: "why", label: "なぜそうなったか", test: (t) => WHY_WORDS.test(t) },
    { key: "next", label: "次に何を確かめるか", test: (t) => NEXT_WORDS.test(t) },
  ],
};

export function checkWriting(section: SectionKey, text: string, context: WritingCheckContext = {}): WritingCheck[] {
  if (text.trim() === "") return [];
  return RULES[section].map((rule) => ({ key: rule.key, label: rule.label, met: rule.test(text, context) }));
}
