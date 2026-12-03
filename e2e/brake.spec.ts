/**
 * docs/architecture.md 9 章の流れ：
 * 開く → ゲート → スキップ → 子作成で負債が増える ／ 対照チェック警告と理由入力 ／
 * __enoteMock.addRun で予測がロックされる ／ ズレと考察を書くと考察済みになりゲートが出なくなる
 */
import { expect, test } from "@playwright/test";
import { addRun, card, closeOpenCard, debtCount, dialog, exportsOf, fillCreateForm, openPage, openSample, savedSection, selectNode, textField } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("考察が空の親から子を作ろうとするとゲートが出て、理由付きでスキップすると子ができて考察負債が 1 増える", async ({ page }) => {
  await expect(debtCount(page)).toHaveText("0");
  await selectNode(page, "0002");

  await page.getByRole("button", { name: "実験を作る", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: "0002 の考察がまだです" })).toBeVisible();
  await expect(dialog(page)).toContainText("予測とのズレ");

  await dialog(page).getByRole("button", { name: "理由を書いてスキップ" }).click();
  await dialog(page).getByRole("button", { name: "この理由でスキップする" }).click();
  await expect(dialog(page)).toContainText("理由を書いてください");

  await dialog(page).getByLabel(/考察を書かない理由/).fill("兄弟ノードの結果と並べてから考察したい");
  await dialog(page).getByLabel(/次に子ノードを作るとき/).check();
  await dialog(page).getByRole("button", { name: "この理由でスキップする" }).click();
  await expect(dialog(page)).toContainText("0002 の考察はスキップとして記録されます");

  await fillCreateForm(page, "few-shot例を3つ足す", "few-shot", "リスト形式で上がったので、例示でさらに上がるか見たい");

  await expect(debtCount(page)).toHaveText("1");
  // 作った子のカードが開いた状態になる
  await expect(openPage(page, "0005")).toBeVisible();

  // next_child でスキップした親からもう 1 つ作ろうとすると、もう一度聞かれる
  await selectNode(page, "0002");
  await expect(page.locator(".skip-band")).toContainText("兄弟ノードの結果と並べてから考察したい");
  await page.getByRole("button", { name: "実験を作る", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: "0002 の考察がまだです" })).toBeVisible();
  await expect(dialog(page)).toContainText("前にも");
});

test("スキップを入力しても作成をやめたら何も記録されない", async ({ page }) => {
  await selectNode(page, "0002");
  await page.getByRole("button", { name: "実験を作る", exact: true }).click();
  await dialog(page).getByRole("button", { name: "理由を書いてスキップ" }).click();
  await dialog(page).getByLabel(/考察を書かない理由/).fill("あとで");
  await dialog(page).getByLabel(/書き出し（発表準備）のときまで聞かない/).check();
  await dialog(page).getByRole("button", { name: "この理由でスキップする" }).click();
  await dialog(page).getByRole("button", { name: "やめる" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(debtCount(page)).toHaveText("0");
  await expect(page.locator(".skip-band")).toHaveCount(0);
});

test("ゲートで「考察を書く」を選ぶと、閉じて最初の空欄にフォーカスが移る", async ({ page }) => {
  await selectNode(page, "0002");
  await page.getByRole("button", { name: "実験を作る", exact: true }).click();
  await dialog(page).getByRole("button", { name: "考察を書く" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator("#field-gap")).toBeFocused();
});

test("変更キーが 2 つあるノードは対照チェックの警告が出て、理由を書くと静かになる", async ({ page }) => {
  await expect(card(page, "0003").locator(".closed-card__conditions")).toHaveClass(/is-caution/);
  await selectNode(page, "0003");
  const band = page.locator(".control-band");
  await expect(band).toHaveClass(/is-open/);
  await expect(band).toContainText("変更キーが 2 個あります");
  await expect(page.locator(".diff-entry--class-env")).toContainText("env.git_commit");
  await expect(page.locator(".diff-entry--class-env")).toContainText("環境の差分");

  const reason = page.locator("#field-diff-override");
  await reason.fill("git_commit はログ出力の修正だけで推論には影響しない");
  await reason.blur();

  await expect(band).toHaveClass(/is-settled/);
  await expect(reason).toHaveValue("git_commit はログ出力の修正だけで推論には影響しない");
  await closeOpenCard(page);
  await expect(card(page, "0003").locator(".closed-card__conditions")).not.toHaveClass(/is-caution/);
});

test("結果が届くと予測がロックされ、日付印が押されて書き換えられなくなる", async ({ page }) => {
  await selectNode(page, "0003");
  const prediction = await textField(page, "prediction");
  await expect(prediction).toBeEditable();
  await expect(page.locator(".date-stamp")).toHaveCount(0);

  await addRun(page, "0003");

  await expect(page.locator(".date-stamp")).toBeVisible();
  await expect(page.locator("#field-prediction")).toHaveAttribute("aria-readonly", "true");
  await expect(page.locator(".results-boundary")).toContainText("結果を取り込んだ");
  await expect(page.locator(".status-step.is-current")).toContainText("結果あり");
});

test("予測を書かないまま結果が入ると「予測なし」の角印が出る", async ({ page }) => {
  await selectNode(page, "0002");
  await page.getByRole("button", { name: "実験を作る", exact: true }).click();
  await dialog(page).getByRole("button", { name: "理由を書いてスキップ" }).click();
  await dialog(page).getByLabel(/考察を書かない理由/).fill("先に回したい");
  await dialog(page).getByLabel(/書き出し（発表準備）のときまで聞かない/).check();
  await dialog(page).getByRole("button", { name: "この理由でスキップする" }).click();
  await fillCreateForm(page, "予測なしで回す", "no-prediction", "確認用");

  await addRun(page, "0005");
  await expect(page.locator(".corner-stamp")).toContainText("予測なし");
  await closeOpenCard(page);
  await expect(card(page, "0005")).toContainText("予測なし");
});

test("予測とのズレと考察を書くと考察済みになり、子を作るときにゲートが出ない", async ({ page }) => {
  await selectNode(page, "0002");
  await (await textField(page, "gap")).fill("0.68 で予測（0.65）より少し上。外れ方は小さい");
  await (await textField(page, "discussion")).fill("リスト形式で、複数化合物の取りこぼしが減ったと考える");
  await page.locator("#field-discussion").blur();

  await expect(page.locator(".status-step.is-current")).toContainText("考察済み");
  await closeOpenCard(page);
  await expect(card(page, "0002").locator(".status-mark")).toHaveClass(/status-mark--reviewed/);

  await selectNode(page, "0002");
  await page.getByRole("button", { name: "実験を作る", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await expect(dialog(page)).not.toContainText("考察がまだです");
});

test("書き出す前に、経路上で考察が空のノードを朱で並べ、このまま書き出せる", async ({ page }) => {
  await selectNode(page, "0003");
  await page.getByRole("button", { name: "書き出す", exact: true }).click();
  await expect(dialog(page).locator(".export-path__item.is-owing")).toContainText("0003");
  await expect(dialog(page).locator(".export-path__item.is-owing")).toHaveCount(1);
  await dialog(page).getByRole("button", { name: "このまま書き出す" }).click();
  await expect(dialog(page)).toHaveCount(0);
  const exported = await exportsOf(page);
  expect(exported).toHaveLength(1);
  expect(exported[0].name).toBe("llm-prompt-study_0003-temp-low.md");
  expect(exported[0].content).toContain("0003");
});

test("入力が止まると保存され、ノードを切り替えても入力は失われない", async ({ page }) => {
  await selectNode(page, "0003");
  await (await textField(page, "question")).fill("temperature を下げると seed 間の分散は半分以下になるか。");
  await selectNode(page, "0001");
  await selectNode(page, "0003");
  await expect(page.locator("#field-question")).toHaveValue("temperature を下げると seed 間の分散は半分以下になるか。");
  expect(await savedSection(page, "0003", "question")).toBe("temperature を下げると seed 間の分散は半分以下になるか。");
});
