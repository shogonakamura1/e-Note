/**
 * 新しいカードの入口：カードの「＋」（子ノード）と、プロジェクトメニューの「新しいルートを作る」。
 */
import { expect, test, type Page } from "@playwright/test";
import { card, debtCount, dialog, openPage, openSample } from "./helpers";

const plus = (page: Page, id: string) => page.locator(`[data-add-child="${id}"]`);

/** experiment のカードの＋ → メニュー → 項目。 */
async function plusMenu(page: Page, id: string, item: "実験を作る" | "issue を書く") {
  await plus(page, id).click();
  await page.getByRole("menuitem", { name: new RegExp(item) }).click();
}

async function fillAndCreate(page: Page, title: string, slug: string, rationale: string, button: string) {
  const form = dialog(page);
  await form.getByLabel("タイトル").fill(title);
  await form.getByLabel(/フォルダ名/).fill(slug);
  await form.getByLabel(/次の判断|なぜここから始めるか/).fill(rationale);
  await form.getByRole("button", { name: button }).click();
  await expect(dialog(page)).toHaveCount(0);
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function cardRects(page: Page): Promise<Rect[]> {
  return page.locator(".react-flow__node").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("閉じたカードの＋→「実験を作る」から子の実験を作れる。作ったカードが開いて問いにフォーカスが移る", async ({ page }) => {
  await plusMenu(page, "0001", "実験を作る");
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await fillAndCreate(page, "few-shot を足す", "few-shot", "ベースラインに例示を足して比べる", "実験を作る");
  await expect(openPage(page, "0005")).toBeVisible();
  await expect(page.locator("#field-question")).toBeFocused();
});

test("考察が空の親の＋→「実験を作る」ではゲートが出て、スキップして作ると負債が増える", async ({ page }) => {
  await plusMenu(page, "0002", "実験を作る");
  await expect(dialog(page).getByRole("heading", { name: "0002 の考察がまだです" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "理由を書いてスキップ" }).click();
  await dialog(page).getByLabel(/考察を書かない理由/).fill("兄弟と並べてから");
  await dialog(page).getByLabel(/次に子ノードを作るとき/).check();
  await dialog(page).getByRole("button", { name: "この理由でスキップする" }).click();
  await fillAndCreate(page, "例示を足す", "examples", "リスト化に加えて例示も", "実験を作る");
  await expect(debtCount(page)).toHaveText("1");
  await expect(openPage(page, "0005")).toBeVisible();
});

test("＋を押してもカードは開かない（やめたら＋にフォーカスが戻る）", async ({ page }) => {
  await plusMenu(page, "0003", "issue を書く");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".open-card")).toHaveCount(0);
  await expect(plus(page, "0003")).toBeFocused();
});

test("issue のカードの＋はメニューを出さず、直接「この issue から実験を作る」。issue の下に issue を書く入口は無い", async ({ page }) => {
  await expect(page.getByRole("button", { name: "0004 から実験を作る" })).toBeVisible();
  await expect(page.getByRole("button", { name: "0001 に追加" })).toBeVisible();
  await plus(page, "0004").click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await expect(dialog(page)).not.toContainText("issue を書く");
  await page.keyboard.press("Escape");
  await card(page, "0004").click();
  await expect(page.locator(".open-card")).not.toContainText("issue を書く");
});

test("＋のメニューはキーボードで動かせて、Esc で閉じて＋に戻る", async ({ page }) => {
  await plus(page, "0001").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: /実験を作る/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: /issue を書く/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(plus(page, "0001")).toBeFocused();
});

test("キーボードで Tab → Enter と進めば＋を押せる", async ({ page }) => {
  await card(page, "0001").focus();
  await page.keyboard.press("Tab");
  await expect(plus(page, "0001")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("heading", { name: "実験を作る" })).toBeVisible();
});

test("開いたカードにも＋がある", async ({ page }) => {
  await card(page, "0001").click();
  await expect(openPage(page, "0001")).toBeVisible();
  await expect(page.locator(".canvas-card.is-open").locator('[data-add-child="0001"]')).toBeVisible();
});

test("プロジェクトメニューから新しいルートを作ると、既存のルートの下に重ならずに並び、開いた状態になる", async ({ page }) => {
  await page.locator(".project-menu__button").click();
  await page.getByRole("button", { name: "新しいルートを作る" }).click();
  await expect(dialog(page).getByRole("heading", { name: "新しいルートを作る" })).toBeVisible();
  await expect(dialog(page)).not.toContainText("考察がまだです");
  await fillAndCreate(page, "検索を足す", "retrieval", "外部知識を使う系統を別に始める", "新しいルートを作る");
  await expect(openPage(page, "0005")).toBeVisible();

  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.locator(".open-card")).toHaveCount(0);
  const rootBox = await card(page, "0001").boundingBox();
  const newBox = await card(page, "0005").boundingBox();
  if (!rootBox || !newBox) throw new Error("no box");
  expect(Math.abs(newBox.x - rootBox.x)).toBeLessThan(2);
  const below = await card(page, "0004").boundingBox();
  expect(newBox.y).toBeGreaterThan((below?.y ?? 0) + (below?.height ?? 0) - 1);
  const rects = await cardRects(page);
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
    }
  }
});
