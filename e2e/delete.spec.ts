/**
 * ノードの削除：確認のモーダルで何が起きるかを見せ、フォルダはゴミ箱へ。子は消したノードの親につなぎ直す。
 */
import { expect, test, type Page } from "@playwright/test";
import { card, dialog, openPage, openSample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

async function startDelete(page: Page, id: string) {
  await card(page, id).click();
  await expect(openPage(page, id)).toBeVisible();
  await openPage(page, id).getByRole("button", { name: "削除", exact: true }).click();
}

const edge = (page: Page, from: string, to: string) => page.getByTestId(`rf__edge-${from}->${to}`);

test("issue を消すと、そこから生やした実験は issue の親につながる", async ({ page }) => {
  // 0004（issue）から実験を生やす
  await page.locator('[data-add-child="0004"]').click();
  const form = dialog(page);
  await form.getByLabel("タイトル").fill("IUPAC名だけ集めて測る");
  await form.getByLabel(/フォルダ名/).fill("iupac-only");
  await form.getByLabel(/次の判断/).fill("IUPAC名の問いだけで正解率を見る");
  await form.getByRole("button", { name: "実験を作る" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(edge(page, "0004", "0005")).toHaveCount(1);

  await startDelete(page, "0004");
  const confirm = dialog(page);
  await expect(confirm.getByRole("heading", { name: "0004 を削除" })).toBeVisible();
  await expect(confirm).toContainText("nodes/0004-q-iupac をゴミ箱に移します。");
  await expect(confirm).toContainText("0005 は 0001 の下につなぎ直します。");
  await confirm.getByRole("button", { name: "削除する" }).click();

  await expect(card(page, "0004")).toHaveCount(0);
  await expect(page.locator(".open-card")).toHaveCount(0);
  await expect(edge(page, "0001", "0005")).toHaveCount(1);
  await expect(page.getByText("0004 をゴミ箱に移しました")).toBeVisible();
});

test("ルートを消すと、子は親のないノードになる。結果があればそれも伝える", async ({ page }) => {
  await startDelete(page, "0001");
  const confirm = dialog(page);
  await expect(confirm).toContainText("0002・0003・0004 は親のないノードになります。");
  await expect(confirm).toContainText("結果（run 2 件）も一緒に移ります。");
  await confirm.getByRole("button", { name: "削除する" }).click();
  await expect(card(page, "0001")).toHaveCount(0);
  for (const id of ["0002", "0003", "0004"]) await expect(card(page, id)).toHaveCount(1);
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
});

test("「やめる」なら何も消さない", async ({ page }) => {
  await startDelete(page, "0003");
  await dialog(page).getByRole("button", { name: "やめる" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(openPage(page, "0003")).toBeVisible();
});
