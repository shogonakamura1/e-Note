/**
 * 結果の図（docs/architecture.md 6.4 / 6.5）：ノードのページには指標ごとの帯の図、カードには最初の指標の小さな図。
 * 点＝run、縦線＝平均、横線＝± std。比較相手（いちばん近い祖先の実験）があれば灰色の行を上に。
 */
import { expect, test } from "@playwright/test";
import { card, openPage, openSample, selectNode } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("結果のあるノードのページに、指標ごとの図が比較相手と並んで出る", async ({ page }) => {
  await selectNode(page, "0002");
  const figure = openPage(page, "0002").getByRole("figure", { name: "結果の図" });
  await expect(figure).toBeVisible();
  await expect(figure.getByRole("heading")).toHaveText(["exact_match", "avg_tokens"]);
  const chart = figure.getByRole("img", { name: /^exact_match：/ });
  await expect(chart).toHaveAttribute(
    "aria-label",
    "exact_match：0001 平均 0.58 ± 0.01414（n=2）、0002 平均 0.68 ± 0.02828（n=2）",
  );
  await expect(chart.locator(".result-strip__row--base .result-strip__dot")).toHaveCount(2);
  await expect(chart.locator(".result-strip__row--self .result-strip__dot")).toHaveCount(2);
  await expect(chart).toContainText("0001（比較）");
  await expect(chart).toContainText("0002（この実験）");
  await expect(figure).toContainText("灰色は比較相手 0001");
});

test("カードには比較相手と並べた小さな図が出る。結果の無いカード・比較相手の無いルートには出ない", async ({ page }) => {
  await expect(card(page, "0002").locator(".closed-card__chart .result-strip__row")).toHaveCount(2);
  await expect(card(page, "0001").locator(".closed-card__chart")).toHaveCount(0);
  await expect(card(page, "0003").locator(".closed-card__chart")).toHaveCount(0);
  await expect(card(page, "0004").locator(".closed-card__chart")).toHaveCount(0);
});

test("結果が届くと、カードとページに図が出る", async ({ page }) => {
  await page.evaluate(async () => {
    const mock = (window as unknown as { __enoteMock: { addRun(n: string, r: string, m: Record<string, number>): Promise<void> } })
      .__enoteMock;
    await mock.addRun("0003", "seed0", { exact_match: 0.6 });
    await mock.addRun("0003", "seed1", { exact_match: 0.62 });
  });
  await expect(card(page, "0003").locator(".closed-card__chart .result-strip__row")).toHaveCount(2);
  await selectNode(page, "0003");
  await expect(openPage(page, "0003").getByRole("img", { name: /^exact_match：0001 平均 0.58/ })).toBeVisible();
});
