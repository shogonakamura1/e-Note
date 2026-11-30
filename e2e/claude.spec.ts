/**
 * Claude のパネル（docs/architecture.md 6.9）。開発用モックの Claude を使う。
 * Claude は読むだけで、ファイルに書くのは人が保存を押したとき（summary.md / config.yaml）だけ。
 */
import { expect, test, type Page } from "@playwright/test";
import { dialog, fillCreateForm, openPage, openSample, selectNode } from "./helpers";

const panel = (page: Page) => page.getByRole("complementary", { name: "Claude" });
const plus = (page: Page, id: string) => page.locator(`[data-add-child="${id}"]`);

async function openPanel(page: Page) {
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect(panel(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("結果のある実験では結果サマリを下書きでき、保存を押すと summary.md が置き換わる", async ({ page }) => {
  await selectNode(page, "0002");
  await openPanel(page);
  await expect(panel(page)).toContainText("0002");
  await expect(panel(page).getByRole("button", { name: "条件の変更案" })).toBeDisabled();

  await panel(page).getByRole("button", { name: "結果サマリを下書き" }).click();
  const turn = panel(page).locator(".claude-turn").last();
  await expect(turn).toContainText("exact_match：平均 0.68");
  await expect(turn).toContainText("読んだもの 2 件");
  await expect(turn).toContainText("いまの summary.md を置き換えます");
  // 保存を押すまではファイルは変わらない
  await expect(openPage(page, "0002").locator(".slip--summary, .markdown").first()).not.toContainText("開発用モック");

  await turn.getByRole("button", { name: "summary.md に保存" }).click();
  await expect(turn).toContainText("summary.md に保存しました");
  await expect(openPage(page, "0002")).toContainText("開発用モックが書いた下書きです");
});

test("判断理由のある新しい実験では条件の変更案を作り、反映すると親との差分に出る", async ({ page }) => {
  await plus(page, "0001").click();
  await page.getByRole("menuitem", { name: /実験を作る/ }).click();
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await fillCreateForm(page, "temperatureを0.3に", "temp-03", "temperature を 0.3 に下げて、ばらつきが減るか見る");
  await expect(openPage(page, "0005")).toBeVisible();

  await openPanel(page);
  await expect(panel(page).getByRole("button", { name: "結果サマリを下書き" })).toBeDisabled();
  await panel(page).getByRole("button", { name: "条件の変更案" }).click();
  const turn = panel(page).locator(".claude-turn").last();
  const diff = turn.getByRole("list", { name: /config.yaml の変更案/ });
  await expect(diff.locator(".line-diff__line--removed")).toContainText("temperature: 0.7");
  await expect(diff.locator(".line-diff__line--added")).toContainText("temperature: 0.3");
  await expect(turn).toContainText("変えたキー：generation.temperature");

  await turn.getByRole("button", { name: "config.yaml に反映" }).click();
  await expect(turn).toContainText("config.yaml に保存しました");
  await expect(openPage(page, "0005").locator(".slip--config")).toContainText("generation.temperature");
  await expect(openPage(page, "0005").locator(".slip--config")).toContainText("0.3");
});

test("Enter で聞き、Shift+Enter で改行する。「新しい会話」でやり取りを片付ける", async ({ page }) => {
  await openPanel(page);
  const input = panel(page).getByLabel("Claude に聞く");
  await input.fill("0002 と 0003 の");
  await input.press("Shift+Enter");
  await input.pressSequentially("条件の違いは？");
  await expect(input).toHaveValue("0002 と 0003 の\n条件の違いは？");
  await expect(panel(page).locator(".claude-turn")).toHaveCount(0);
  await input.fill("0002 と 0003 の条件の違いは？");
  await input.press("Enter");
  const turn = panel(page).locator(".claude-turn").last();
  await expect(turn).toContainText("0002 と 0003 の条件の違いは？");
  await expect(turn.locator(".claude-turn__answer")).toContainText("開発用モックの答えです");
  await expect(input).toHaveValue("");

  await panel(page).getByRole("button", { name: "新しい会話" }).click();
  await expect(panel(page).locator(".claude-turn")).toHaveCount(0);
});

test("動いているあいだは「中止」で止められ、中止したことが残る", async ({ page }) => {
  await openPanel(page);
  await panel(page).getByLabel("Claude に聞く").fill("長い質問");
  await panel(page).getByRole("button", { name: "聞く" }).click();
  await panel(page).getByRole("button", { name: "中止" }).click();
  await expect(panel(page).locator(".claude-turn").last()).toContainText("中止しました。");
  await expect(panel(page).getByRole("button", { name: "聞く" })).toBeVisible();
});

test("claude CLI が見つからないときは直し方を出し、頼めないようにする", async ({ page }) => {
  await page.evaluate(() =>
    (window as unknown as { __enoteMock: { setClaudeAvailable(v: boolean): void } }).__enoteMock.setClaudeAvailable(false),
  );
  await selectNode(page, "0002");
  await openPanel(page);
  await expect(panel(page)).toContainText("claude CLI（Claude Code）が見つかりません");
  await expect(panel(page).getByRole("button", { name: "結果サマリを下書き" })).toBeDisabled();
  await expect(panel(page).getByLabel("Claude に聞く")).toBeDisabled();
});

test("動いているあいだは Esc で中断でき、開いているカードは閉じない", async ({ page }) => {
  await selectNode(page, "0002");
  await openPanel(page);
  const input = panel(page).getByLabel("Claude に聞く");
  await input.fill("長い質問");
  await input.press("Enter");
  await expect(panel(page).getByRole("button", { name: "中止" })).toBeVisible();
  await input.press("Escape");
  await expect(panel(page).locator(".claude-turn").last()).toContainText("中止しました。");
  await expect(openPage(page, "0002")).toBeVisible();
});

test("パネルの幅は左端のつまみで変えられ、次に開いたときも同じ幅", async ({ page }) => {
  await openPanel(page);
  const before = (await panel(page).boundingBox())!.width;
  const handle = page.getByRole("separator", { name: /Claude のパネルの幅/ });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 150, box.y + 200, { steps: 5 });
  await page.mouse.up();
  const dragged = (await panel(page).boundingBox())!.width;
  expect(dragged).toBeGreaterThan(before + 120);

  await handle.focus();
  await handle.press("ArrowRight");
  expect((await panel(page).boundingBox())!.width).toBeLessThan(dragged);
  const kept = (await panel(page).boundingBox())!.width;

  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  expect((await panel(page).boundingBox())!.width).toBeCloseTo(kept, 0);
});
