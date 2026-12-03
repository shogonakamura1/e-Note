/**
 * 実験のページの欄とブロック：欄（判断・問い・予測・条件・結果・予測とのズレ・考察）はいつもあり、消せない。
 * 新しい実験の欄は空で＋だけ。＋でブロック（文章／条件の差分／数値の結果）を足し、ブロックの右上の × で消す。
 * 実行の記録：Claude が実験コードのフォルダとノードのファイルを読んでまとめ、結果の下に畳んで出す。
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { card, dialog, openPage, openSample } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

const row = (pageLoc: Locator, name: string) => pageLoc.getByRole("region", { name, exact: true });

/** 出発点とその下の最初の実験を作り、実験のページを開いたまま返す（欄は空から始まる）。 */
async function newExperiment(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "新しい出発点", exact: true }).click();
  const start = dialog(page);
  await start.getByLabel("タイトル").fill("新しいデータ");
  await start.getByLabel(/フォルダ名/).fill("new-data");
  await start.getByLabel("なぜここから始めるか").fill("新しいデータが届いた");
  await start.getByRole("button", { name: "出発点を作る" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await page.locator('[data-add-child="0005"]').click();
  const form = dialog(page);
  await form.getByLabel("タイトル").fill("部品に分ける");
  await form.getByLabel(/フォルダ名/).fill("split");
  await form.getByLabel(/最初の判断/).fill("正解データの中身を知りたい");
  await form.getByRole("button", { name: "実験を作る" }).click();
  await expect(dialog(page)).toHaveCount(0);
  const p = openPage(page, "0006");
  await expect(p).toBeVisible();
  return p;
}

test("欄はいつもあり、消すボタンは無い。新しい実験の欄は空で＋だけ（問いは作った直後に書ける）", async ({ page }) => {
  const p = await newExperiment(page);
  for (const name of ["予測", "条件", "結果", "予測とのズレ", "考察"]) {
    await expect(row(p, name)).toBeVisible();
    await expect(row(p, name).locator("textarea, .slip")).toHaveCount(0);
    await expect(row(p, name).locator("[data-add-block]")).toHaveCount(1);
  }
  await expect(p.locator("#field-question")).toBeFocused();
  await expect(p.getByRole("button", { name: /^消す$/ })).toHaveCount(0);
});

test("＋で文章のブロックを出して書き、× で消す（中身があれば一度たずねる）", async ({ page }) => {
  const p = await newExperiment(page);
  const prediction = row(p, "予測");
  await prediction.getByRole("button", { name: "予測にテキストを足す" }).click();
  const field = p.locator("#field-prediction");
  await expect(field).toBeFocused();
  await field.fill("試料名・実験の種類・装置名の 3 つに分かれる");
  await field.blur();
  await expect(page.locator(".unsaved-mark")).toHaveCount(0);

  await prediction.hover();
  await prediction.getByRole("button", { name: "予測を消す" }).click();
  await prediction.getByRole("button", { name: "やめる" }).click();
  await expect(field).toHaveValue("試料名・実験の種類・装置名の 3 つに分かれる");

  await prediction.hover();
  await prediction.getByRole("button", { name: "予測を消す" }).click();
  await prediction.getByRole("button", { name: "消す", exact: true }).click();
  await expect(p.locator("#field-prediction")).toHaveCount(0);
  await expect(prediction.getByRole("button", { name: "予測にテキストを足す" })).toBeVisible();
});

test("条件には文章と条件の差分の両方を足せ、条件の差分は × で外せる（文章は残る）", async ({ page }) => {
  const p = await newExperiment(page);
  const conditions = row(p, "条件");
  await conditions.getByRole("button", { name: "条件にブロックを足す" }).click();
  await conditions.getByRole("button", { name: "条件の差分（config.yaml）" }).click();
  await expect(conditions).toContainText("出発点 0005 との差分");

  await conditions.getByRole("button", { name: "条件にテキストを足す" }).click();
  await p.locator("#field-conditions").fill("正解データを部品に分けて表にしてください。");
  await p.locator("#field-conditions").blur();
  await expect(page.locator(".unsaved-mark")).toHaveCount(0);

  await conditions.getByRole("button", { name: "条件の差分のブロックを外す" }).click();
  await expect(conditions).not.toContainText("config.yaml");
  await expect(p.locator("#field-conditions")).toHaveValue("正解データを部品に分けて表にしてください。");
  await expect(conditions.getByRole("button", { name: "条件に条件の差分（config.yaml）を足す" })).toBeVisible();
});

test("結果は＋から文章を足して書ける。書くと予測がロックされる", async ({ page }) => {
  const p = await newExperiment(page);
  await row(p, "予測").getByRole("button", { name: "予測にテキストを足す" }).click();
  await p.locator("#field-prediction").fill("3 つに分かれる");
  await p.locator("#field-prediction").blur();
  await expect(page.locator(".unsaved-mark")).toHaveCount(0);

  const results = row(p, "結果");
  await results.getByRole("button", { name: "結果にブロックを足す" }).click();
  await results.getByRole("button", { name: "テキスト" }).click();
  await results.getByLabel("summary.md").fill("部品は試料名・実験の種類・装置名の 3 つ。");
  await results.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.locator(".results-boundary.is-arrived")).toBeVisible();
  await expect(p.getByLabel(/^予測確定/)).toBeVisible();
});

test("前からある実験は、条件の差分と数値の結果のブロックがそのまま出る。子もそれを引き継ぐ", async ({ page }) => {
  const p = await (async () => {
    await card(page, "0001").click();
    const loc = openPage(page, "0001");
    await expect(loc).toBeVisible();
    return loc;
  })();
  await expect(row(p, "条件")).toContainText("config.yaml");
  await expect(p.locator(".runs-table")).toHaveCount(1);
  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();

  await page.locator('[data-add-child="0001"]').click();
  await page.getByRole("menuitem", { name: /実験を作る/ }).click();
  const form = dialog(page);
  await form.getByLabel("タイトル").fill("few-shot を足す");
  await form.getByLabel(/フォルダ名/).fill("few-shot");
  await form.getByLabel(/次の判断/).fill("ベースラインの次");
  await form.getByRole("button", { name: "実験を作る" }).click();
  const child = openPage(page, "0005");
  await expect(child).toBeVisible();
  await expect(row(child, "条件")).toContainText("親 0001 との差分");
});

test("実行の記録：実験コードのフォルダを選んで Claude にまとめさせ、保存すると結果の下に畳んで出る", async ({ page }) => {
  await card(page, "0002").click();
  const p = openPage(page, "0002");
  await expect(p).toBeVisible();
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
