/**
 * 数値で測らない実験の結果：結果の欄に＋で文章のブロックを足して書く（summary.md）。書いた時点で結果が入ったとして予測をロックする。
 */
import { expect, test } from "@playwright/test";
import { card, openPage, openSample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("結果がまだの実験には結果の文章のブロックを足せ、書くと予測がロックされて結果ありになる", async ({ page }) => {
  await card(page, "0003").click();
  const p = openPage(page, "0003");
  await expect(p).toBeVisible();
  await expect(p.locator(".results-boundary.is-waiting")).toBeVisible();

  await p.getByRole("button", { name: "結果にテキストを足す" }).click();
  await p.getByLabel("summary.md").fill("部品は試料名・実験の種類・装置名の 3 つ。型番が入るのは装置名だけ。");
  await p.getByRole("button", { name: "保存", exact: true }).click();

  await expect(p.locator(".results-boundary.is-arrived")).toBeVisible();
  await expect(p.getByLabel(/^予測確定/)).toBeVisible();
  await expect(p).toContainText("部品は試料名・実験の種類・装置名の 3 つ。");
  await expect(p.getByRole("button", { name: "結果にテキストを足す" })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "編集", exact: true })).toBeVisible();

  await p.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(card(page, "0003")).toContainText("結果あり");
});
