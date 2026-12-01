/**
 * 人間が書く欄の「書き方の例」。研究を始めたばかりの人が、何をどの粒度で書けばよいか分かるように。
 * 例はサンプル（llm-prompt-study：化合物名の抽出）に合わせている。
 */
import type { SectionKey } from "../../../lib/types";

export interface SectionGuide {
  /** この欄で書くこと（1 文）。 */
  purpose: string;
  /** 書くときに入れる要素。 */
  points: readonly string[];
  good: string;
  weak: string;
}

export const WRITING_GUIDES: Readonly<Record<SectionKey, SectionGuide>> = {
  question: {
    purpose: "この実験で確かめる 1 つのこと。",
    points: ["親から何を 1 つ変えるか", "何を見て判断するか（指標や現象）"],
    good: "出力形式を JSON リストに強制すると、複数化合物を含む文での取りこぼしは減るか。",
    weak: "JSON 出力を試してみる。",
  },
  prediction: {
    purpose: "結果を見る前の自分の読み。",
    points: ["どの指標が", "どちら向きに", "どのくらい（数字で）", "なぜそう思うか"],
    good: "exact_match が 0.58 から 0.65 程度に上がる。取りこぼしは複数化合物の文に集中しているので、配列で列挙させれば漏れが減るはずだから。",
    weak: "精度が上がると思う。",
  },
  gap: {
    purpose: "予測と結果を突き合わせる。",
    points: ["当たり／外れ／部分的", "予測の数字と実際の数字を並べる", "予想していなかったこと"],
    good: "部分的に当たり。exact_match は予測 0.65 に対して 0.68 ± 0.03（n=2 なので、まだ確かな差とは言えない）。平均トークン数が 89 → 107 に増えたのは予想していなかった。",
    weak: "だいたい予想どおり。",
  },
  discussion: {
    purpose: "なぜそうなったと考えるか。",
    points: ["なぜそうなったか（仮説）", "ほかの説明はないか", "次に何を確かめるか"],
    good: "配列で出させたことで、全部を列挙するタスクとして扱われた可能性がある。ただし出力も長くなっているので、単に長く書いたから拾えただけかもしれない。次は出力長をそろえて比べたい。",
    weak: "0.68 になった。JSON にすると良い。",
  },
};
