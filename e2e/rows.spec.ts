/**
 * 実験のページの欄：ノードごとに消す・戻す・足す、条件と結果の中身の種類を選ぶ、子は親の欄の設定を引き継ぐ。
 * 実行の記録：Claude が実験コードのフォルダとノードのファイルを読んでまとめ、結果の下に畳んで出す。
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { card, dialog, fillCreateForm, openPage, openSample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

const row = (pageLoc: Locator, name: string) => pageLoc.getByRole("region", { name, exact: true });

async function open(page: Page, id: string): Promise<Locator> {
  await card(page, id).click();
  const p = openPage(page, id);
  await expect(p).toBeVisible();
  return p;
}

async function rowNames(p: Locator): Promise<string[]> {
  return p.locator("section.page-row .page-row__title").allInnerTexts();
}

test("要らない欄は消せて、消した欄から戻せる。予測・予測とのズレ・考察は消せない", async ({ page }) => {
  const p = await open(page, "0003");
  const question = row(p, "問い");
  await question.hover();
  await question.getByRole("button", { name: "消す" }).click();
  await expect(p.locator("#field-question")).toHaveCount(0);
  const hidden = p.getByRole("group", { name: "消した欄" });
  await expect(hidden).toContainText("問い");

  for (const name of ["予測", "予測とのズレ", "考察"]) {
    await expect(row(p, name).getByRole("button", { name: "消す" })).toHaveCount(0);
  }

  await hidden.getByRole("button", { name: "問い" }).click();
  await expect(p.locator("#field-question")).toHaveValue(/temperatureを0.7から0.2に下げると/);
  await expect(p.getByRole("group", { name: "消した欄" })).toHaveCount(0);
});

test("下に欄を足すと、その位置に欄が増えて書ける。書いた中身は開き直しても残る", async ({ page }) => {
  let p = await open(page, "0003");
  const conditions = row(p, "条件");
  await conditions.hover();
  await conditions.getByRole("button", { name: "下に欄を足す" }).click();
  await conditions.getByLabel("足す欄の名前").fill("使ったプロンプト");
  await conditions.getByLabel("足す欄の名前").press("Enter");

  const added = row(p, "使ったプロンプト");
  await expect(added).toBeVisible();
  const names = await rowNames(p);
  expect(names.indexOf("使ったプロンプト")).toBe(names.indexOf("条件") + 1);

  await added.getByRole("textbox").fill("正解データを部品に分けて表にしてください。");
  await added.getByRole("textbox").blur();
  await expect(page.locator(".unsaved-mark")).toHaveCount(0);
  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  p = await open(page, "0003");
  await expect(row(p, "使ったプロンプト").getByRole("textbox")).toHaveValue("正解データを部品に分けて表にしてください。");
});

test("条件をテキストにすると文章で書け、config の差分は出ない", async ({ page }) => {
  const p = await open(page, "0003");
  const conditions = row(p, "条件");
  await conditions.hover();
  await conditions.getByLabel("条件の種類").selectOption("text");
  await expect(p.locator("#field-conditions")).toBeVisible();
  await expect(conditions).not.toContainText("config.yaml");
  await p.locator("#field-conditions").fill("Claude に投げたプロンプト");
  await p.locator("#field-conditions").blur();
  await expect(page.locator(".unsaved-mark")).toHaveCount(0);
});

test("結果をテキストにすると、数値の表は出ず summary.md の欄だけになる", async ({ page }) => {
  const p = await open(page, "0002");
  await expect(p.locator(".runs-table")).toHaveCount(1);
  const results = row(p, "結果");
  await results.hover();
  await results.getByLabel("結果の種類").selectOption("text");
  await expect(p.locator(".runs-table")).toHaveCount(0);
  await expect(row(p, "結果")).toContainText("summary.md");
});

test("子の実験は、親の欄の設定（消した欄・足した欄・種類）を引き継ぐ", async ({ page }) => {
  const p = await open(page, "0001");
  const question = row(p, "問い");
  await question.hover();
  await question.getByRole("button", { name: "消す" }).click();
  await expect(p.getByRole("group", { name: "消した欄" })).toContainText("問い");
  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();

  await page.locator('[data-add-child="0001"]').click();
  await page.getByRole("menuitem", { name: /実験を作る/ }).click();
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await fillCreateForm(page, "few-shot を足す", "few-shot", "ベースラインの次");
  const child = openPage(page, "0005");
  await expect(child).toBeVisible();
  await expect(child.locator("#field-question")).toHaveCount(0);
  await expect(child.getByRole("group", { name: "消した欄" })).toContainText("問い");
});

test("実行の記録：実験コードのフォルダを選んで Claude にまとめさせ、保存すると結果の下に畳んで出る", async ({ page }) => {
  const p = await open(page, "0002");
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  const panel = page.locator(".claude-panel");
  await panel.getByRole("button", { name: "実行の記録をまとめる" }).click();
  await expect(panel.getByRole("button", { name: "run-notes.md に保存" })).toBeVisible({ timeout: 10_000 });
  await panel.getByRole("button", { name: "run-notes.md に保存" }).click();

  const notes = p.locator("details.run-notes");
  await expect(notes).toBeVisible();
  await expect(notes.locator("summary")).toHaveText("実行の記録（Claude がまとめた）");
  await notes.locator("summary").click();
  await expect(notes.locator(".run-notes__body")).not.toBeEmpty();
});
