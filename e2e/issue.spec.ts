/**
 * issue（docs/architecture.md 6.4〜6.6）：実験の途中でも書ける「次にやりたいこと・疑問」。そこから実験を生やす。
 * issue を書くときはゲートなし、実験を作るときだけゲート（issue から作るときは issue の親の実験）。
 */
import { expect, test, type Page } from "@playwright/test";
import { addRun, card, closeOpenCard, debtCount, dialog, openPage, openSample, selectNode, textField } from "./helpers";

const plus = (page: Page, id: string) => page.locator(`[data-add-child="${id}"]`);

async function writeIssueFromPlus(page: Page, parentId: string, title: string, body: string) {
  await plus(page, parentId).click();
  await page.getByRole("menuitem", { name: /issue を書く/ }).click();
  await expect(dialog(page).getByRole("heading", { name: `${parentId} に issue を書く` })).toBeVisible();
  await dialog(page).getByLabel("タイトル").fill(title);
  await dialog(page).getByLabel(/内容/).fill(body);
  await dialog(page).getByRole("button", { name: "issue を書く" }).click();
  await expect(dialog(page)).toHaveCount(0);
}

/** issue（0004 など）の＋から実験を作る（ゲートが無い前提）。 */
async function experimentFromIssue(page: Page, issueId: string, title: string, slug: string) {
  await plus(page, issueId).click();
  const form = dialog(page);
  await expect(form.getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await form.getByLabel("タイトル").fill(title);
  await form.getByLabel(/フォルダ名/).fill(slug);
  await form.getByLabel(/次の判断/).fill(`#${issueId} を確かめる`);
  await form.getByRole("button", { name: "実験を作る" }).click();
  await expect(dialog(page)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("考察が空の実験の＋→「issue を書く」はゲートなしで書け、元のカードは開いたまま・負債は増えない", async ({ page }) => {
  await selectNode(page, "0002");
  await writeIssueFromPlus(page, "0002", "few-shotも試したい", "例示を足せば複数化合物でも取りこぼさないか");
  await expect(page.locator(".toast").last()).toContainText("#0005 を書きました");
  await expect(openPage(page, "0002")).toBeVisible();
  await expect(debtCount(page)).toHaveText("0");
  await expect(card(page, "0005")).toContainText("issue");
  await expect(card(page, "0005")).toContainText("未解決");
  await expect(card(page, "0005")).toHaveClass(/is-issue/);
});

test("issue の＋から実験を作ると、issue の親の実験のゲートが出る", async ({ page }) => {
  await writeIssueFromPlus(page, "0002", "few-shotも試したい", "");
  await plus(page, "0005").click();
  await expect(dialog(page).getByRole("heading", { name: "0002 の考察がまだです" })).toBeVisible();
});

test("issue から作った実験の条件は、issue の親の実験と比べる。カードに「#0004 から」が付く", async ({ page }) => {
  await experimentFromIssue(page, "0004", "IUPAC名だけの評価セット", "iupac-only");
  await expect(openPage(page, "0005")).toBeVisible();
  await expect(page.locator(".from-issue")).toContainText("#0004");
  await expect(page.locator(".from-issue").getByRole("checkbox")).toBeChecked();
  await expect(page.locator(".slip--config .slip__caption")).toContainText("0001 との差分（issue #0004 を挟む）");
  await expect(page.locator(".slip--config")).toContainText("親と同じ設定です");
  await closeOpenCard(page);
  await expect(card(page, "0005")).toContainText("#0004 から");
});

test("closes の実験に考察を書いて考察済みにすると、issue が「0005 で解決」になる。開き直すと開いたまま", async ({ page }) => {
  await experimentFromIssue(page, "0004", "IUPAC名だけの評価セット", "iupac-only");
  await addRun(page, "0005");
  await (await textField(page, "gap")).fill("思ったほど差は無かった");
  await (await textField(page, "discussion")).fill("IUPAC 名だけが弱いわけではない");
  await page.locator("#field-discussion").blur();
  await expect(page.locator(".status-step.is-current")).toContainText("考察済み");
  await closeOpenCard(page);
  await expect(card(page, "0004")).toContainText("0005 で解決");
  await expect(card(page, "0004")).toHaveClass(/is-closed-issue/);

  await selectNode(page, "0004");
  await page.getByRole("button", { name: "開き直す" }).click();
  await expect(page.locator(".issue-state")).toHaveText("未解決");
  await selectNode(page, "0005");
  await (await textField(page, "discussion")).fill("IUPAC 名だけが弱いわけではない（追記）");
  await page.locator("#field-discussion").blur();
  await page.waitForTimeout(600);
  await closeOpenCard(page);
  await expect(card(page, "0004")).toContainText("未解決");
});

test("issue を見送りとして閉じられ、カードが薄くなる", async ({ page }) => {
  await selectNode(page, "0004");
  await expect(page.locator(".node-page--issue")).toBeVisible();
  await expect(page.locator(".open-card")).not.toContainText("予測とのズレ");
  await page.getByRole("button", { name: "見送りとして閉じる" }).click();
  await expect(page.locator(".issue-state")).toHaveText("見送り");
  await closeOpenCard(page);
  await expect(card(page, "0004")).toContainText("見送り");
  await expect(card(page, "0004")).toHaveClass(/is-closed-issue/);
});

test("プロジェクトメニューから、どの実験にも属さない issue を書ける", async ({ page }) => {
  await page.locator(".project-menu__button").click();
  await page.getByRole("button", { name: /issue を書く/ }).click();
  await expect(dialog(page).getByRole("heading", { name: "issue を書く" })).toBeVisible();
  await dialog(page).getByLabel("タイトル").fill("別のデータセットでも試す");
  await dialog(page).getByRole("button", { name: "issue を書く" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".open-card")).toHaveCount(0);
  const root = await card(page, "0001").boundingBox();
  const issue = await card(page, "0005").boundingBox();
  expect(Math.abs((issue?.x ?? 0) - (root?.x ?? 0))).toBeLessThan(2);
  await expect(card(page, "0005")).toContainText("issue");
});
