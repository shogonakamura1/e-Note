import { describe, expect, it } from "vitest";
import { checkWriting, type WritingCheck } from "./writingCheck";

function met(checks: readonly WritingCheck[]): Record<string, boolean> {
  return Object.fromEntries(checks.map((c) => [c.key, c.met]));
}

describe("checkWriting（予測）", () => {
  it("returns nothing for a blank field so the empty field shows only the guide", () => {
    expect(checkWriting("prediction", "")).toEqual([]);
    expect(checkWriting("prediction", "  \n ")).toEqual([]);
  });

  it("finds all four points in a well-formed prediction", () => {
    const text =
      "exact_match が 0.58 から 0.65 程度に上がる。取りこぼしは複数化合物の文に集中しているので、配列で出させれば列挙漏れが減るはずだ。";
    expect(met(checkWriting("prediction", text))).toEqual({
      metric: true,
      direction: true,
      amount: true,
      reason: true,
    });
  });

  it("flags a vague prediction that cannot turn out wrong", () => {
    expect(met(checkWriting("prediction", "良くなると思う。"))).toEqual({
      metric: false,
      direction: true,
      amount: false,
      reason: false,
    });
  });

  it("does not take a 'from' (0.7から) for a reason", () => {
    const checks = met(checkWriting("prediction", "temperature を 0.7から0.2 にすると正解率は 0.6 に下がる"));
    expect(checks.reason).toBe(false);
    expect(checks.metric).toBe(true);
  });

  it("accepts metric names the project actually records", () => {
    expect(met(checkWriting("prediction", "hit は 2 倍に増える")).metric).toBe(false);
    const checks = met(checkWriting("prediction", "hit は 2 倍に増える", { metricNames: ["hit"] }));
    expect(checks.metric).toBe(true);
    expect(checks.amount).toBe(true);
  });

  it("matches a short metric name only as a whole word", () => {
    expect(met(checkWriting("prediction", "emphasis を変えると上がる", { metricNames: ["em"] })).metric).toBe(false);
    expect(met(checkWriting("prediction", "em が上がる", { metricNames: ["em"] })).metric).toBe(true);
  });

  it("takes polite forms of から (ですから／ますから) as a reason", () => {
    expect(met(checkWriting("prediction", "漏れが減ると思います。集中していますから。")).reason).toBe(true);
  });

  it("keeps the order: metric, direction, amount, reason", () => {
    expect(checkWriting("prediction", "x").map((c) => c.key)).toEqual(["metric", "direction", "amount", "reason"]);
  });
});

describe("checkWriting（予測とのズレ）", () => {
  it("wants a verdict and the numbers side by side", () => {
    expect(met(checkWriting("gap", "部分的に当たり。0.65 の予測に対して 0.68 だった。"))).toEqual({
      verdict: true,
      numbers: true,
    });
  });

  it("flags a gap that says nothing concrete", () => {
    expect(met(checkWriting("gap", "だいたいこんな感じ。"))).toEqual({ verdict: false, numbers: false });
  });
});

describe("checkWriting（考察）", () => {
  it("flags a discussion that only restates the result", () => {
    expect(met(checkWriting("discussion", "0.68 になった。JSON にすると良い。"))).toEqual({
      why: false,
      next: false,
    });
  });

  it("finds a cause hypothesis and a next step", () => {
    const text =
      "配列で出させたことで、列挙するタスクとして扱われた可能性がある。ただし出力も長くなっているので、次は出力長をそろえて比べたい。";
    expect(met(checkWriting("discussion", text))).toEqual({ why: true, next: true });
  });
});

describe("checkWriting（問い）", () => {
  it("has no automatic check", () => {
    expect(checkWriting("question", "出力形式を変えると取りこぼしは減るか。")).toEqual([]);
  });
});
