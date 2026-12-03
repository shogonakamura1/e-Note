/**
 * 研究を始めたばかりの人向けの手がかり（docs/architecture.md 6.3 / 6.5）：
 * やること ／ 結果表の親との差とばらつきの注意。
 * どれも表示だけで、ゲートやステータスは変えない。
 */
import { expect, test, type Page } from "@playwright/test";
import { dialog, fillCreateForm, openPage, openSample, selectNode } from "./helpers";

const plus = (page: Page, id: string) => page.locator(`[data-add-child="${id}"]`);

async function addRuns(page: Page, nodeId: string, values: readonly number[]): Promise<void> {
  await page.evaluate(
    async ([id, list]) => {
      const mock = (window as unknown as { __enoteMock: { addRun(n: string, r: string, m: Record<string, number>): Promise<void> } })
        .__enoteMock;
      for (const [i, v] of list.entries()) await mock.addRun(id, `seed${i}`, { exact_match: v });
    },
    [nodeId, values] as const,
  );
}

function todoButton(page: Page) {
  return page.getByRole("button", { name: /^やること/ });
}

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("やること：考察待ちのノードが一覧に出て、選ぶとそのカードが開く。新しい実験は予測待ちに入る", async ({ page }) => {
  await expect(todoButton(page)).toContainText("1");
  await todoButton(page).click();
  const reflect = page.locator(".todo-group--reflect");
  await expect(reflect).toContainText("0002");
  await reflect.getByRole("button", { name: /0002/ }).click();
  await expect(openPage(page, "0002")).toBeVisible();

  await plus(page, "0001").click();
  await page.getByRole("menuitem", { name: /実験を作る/ }).click();
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await fillCreateForm(page, "few-shot例を3つ足す", "few-shot", "ベースラインの次に例示の効果を見たい");
  await expect(openPage(page, "0005")).toBeVisible();

  await expect(todoButton(page)).toContainText("2");
  await todoButton(page).click();
  await expect(page.locator(".todo-group--predict")).toContainText("0005");
});

test("結果表に比較相手との差と、run が少ないことの注意が出る", async ({ page }) => {
  await selectNode(page, "0002");
  const table = openPage(page, "0002").locator(".runs-table");
  const deltaRow = table.locator("tfoot tr").filter({ hasText: "0001 との差" });
  await expect(deltaRow).toContainText("+0.1");
  await expect(deltaRow).toContainText("+17.5");
  const notes = openPage(page, "0002").locator(".variance-notes");
  await expect(notes).toContainText("run が 2 つ");
  await expect(notes).not.toContainText("差とは言えない");
});

test("差が seed のばらつき以下なら、差があるとは言えないと知らせる", async ({ page }) => {
  await addRuns(page, "0003", [0.57, 0.6]);
  await selectNode(page, "0003");
  await expect(openPage(page, "0003").locator(".runs-table tfoot")).toContainText("ばらつき内");
  await expect(openPage(page, "0003").locator(".variance-notes")).toContainText(
    "exact_match：0001 との差 +0.005 は std 0.02121 以内（差とは言えない）",
  );
});
