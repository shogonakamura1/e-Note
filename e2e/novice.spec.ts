/**
 * 研究を始めたばかりの人向けの手がかり（docs/architecture.md 6.3 / 6.5）：
 * 書き方の目安と例 ／ 実行のしかた ／ やること ／ 結果表の親との差とばらつきの注意。
 * どれも表示だけで、ゲートやステータスは変えない。
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { dialog, fillCreateForm, openPage, openSample, selectNode } from "./helpers";

const plus = (page: Page, id: string) => page.locator(`[data-add-child="${id}"]`);

function checkItem(page: Page, nodeId: string, label: string) {
  return openPage(page, nodeId).locator(".writing-check__item").filter({ hasText: label });
}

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

test("予測を書くと、書き方の目安（指標・向き・どのくらい・なぜ）が埋まっていく。書き方の例は開いて読める", async ({ page }) => {
  await selectNode(page, "0003");
  // サンプル 0003 の予測は「どのくらい」「なぜ」が無い
  await expect(checkItem(page, "0003", "どちら向きに")).toHaveAttribute("data-met", "true");
  await expect(checkItem(page, "0003", "どのくらい")).toHaveAttribute("data-met", "false");
  await expect(checkItem(page, "0003", "なぜそう思うか")).toHaveAttribute("data-met", "false");

  await page.locator("#field-prediction").fill(
    "seed 間の std は 0.03 から 0.01 程度に下がる。サンプリングの揺れが主な原因のはずだから。",
  );
  for (const label of ["どの指標が", "どちら向きに", "どのくらい", "なぜそう思うか"]) {
    await expect(checkItem(page, "0003", label)).toHaveAttribute("data-met", "true");
  }

  const guide = openPage(page, "0003").locator(".writing-guide--prediction");
  await expect(guide.locator(".writing-guide__body")).toBeHidden();
  await guide.getByText("書き方の例").click();
  await expect(guide.locator(".writing-guide__body")).toContainText("弱い例");
});

test("考察が結果の言い直しだけだと「なぜそうなったか」が空いたままになる（止めはしない）", async ({ page }) => {
  await selectNode(page, "0002");
  await page.locator("#field-discussion").fill("0.68 になった。JSON にすると良い。");
  await expect(checkItem(page, "0002", "なぜそうなったか")).toHaveAttribute("data-met", "false");
  await expect(checkItem(page, "0002", "次に何を確かめるか")).toHaveAttribute("data-met", "false");
});

test("結果がまだの実験には「実行のしかた」が出て、コマンドと頼み方にこのノードのフォルダが入る", async ({ page }) => {
  await selectNode(page, "0003");
  const guide = openPage(page, "0003").locator(".run-guide");
  await expect(guide).toBeVisible();
  await guide.getByText("実行のしかた").click();
  await expect(guide.locator(".run-guide__code").first()).toContainText(
    "NODE='/Users/demo/research/llm-prompt-study/nodes/0003-temp-low'",
  );
  await expect(guide).toContainText("for seed in 0 1; do");
  await expect(guide).toContainText('"exact_match": 0.0');
  await expect(guide).toContainText("/Users/demo/research/llm-prompt-study/EXPERIMENTS.md");
  await expect(guide.getByRole("button", { name: "コピー" })).toHaveCount(3);

  // 結果が入った実験には出さない
  await selectNode(page, "0002");
  await expect(openPage(page, "0002").locator(".run-guide")).toHaveCount(0);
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
  await expect(notes).not.toContainText("差があるとは言えません");
});

test("差が seed のばらつき以下なら、差があるとは言えないと知らせる", async ({ page }) => {
  await addRuns(page, "0003", [0.57, 0.6]);
  await selectNode(page, "0003");
  await expect(openPage(page, "0003").locator(".runs-table tfoot")).toContainText("ばらつき内");
  await expect(openPage(page, "0003").locator(".variance-notes")).toContainText(
    "exact_match：0001 との差 +0.005 は、seed のばらつき（std 0.02121）以下です",
  );
});

/** 位置が落ち着くまで待ってから測る（カードが開く動きの途中で測らない）。 */
async function settledBox(locator: Locator): Promise<{ x: number; y: number }> {
  let last = "";
  for (let i = 0; i < 40; i += 1) {
    const box = await locator.boundingBox();
    const key = box ? `${Math.round(box.x)},${Math.round(box.y)}` : "";
    if (box && key === last) return { x: box.x, y: box.y };
    last = key;
    await locator.page().waitForTimeout(50);
  }
  throw new Error("位置が落ち着きませんでした");
}

test("「書き方の例」は開いても閉じても同じ場所にある", async ({ page }) => {
  await selectNode(page, "0003");
  // 目安（✓ の一覧）が出ている予測の欄で確かめる。以前は開くと目安の右から次の行の左へ移っていた
  await expect(openPage(page, "0003").locator(".writing-check")).not.toHaveCount(0);
  const summary = openPage(page, "0003").locator(".writing-guide--prediction .writing-guide__summary");
  const closed = await settledBox(summary);
  await summary.click();
  await expect(openPage(page, "0003").locator(".writing-guide--prediction .writing-guide__body")).toBeVisible();
  const opened = await settledBox(summary);
  expect(opened.x).toBeCloseTo(closed.x, 0);
  expect(opened.y).toBeCloseTo(closed.y, 0);
  await summary.click();
  const reclosed = await settledBox(summary);
  expect(reclosed.x).toBeCloseTo(closed.x, 0);
  expect(reclosed.y).toBeCloseTo(closed.y, 0);
});
