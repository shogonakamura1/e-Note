/**
 * 新しいカードの入口：カードの「＋」（子ノード）と、木の下の「新しい出発点」・プロジェクトメニューの「新しい出発点を作る」。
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

/** 2 枚のカードの左端の差（閉じる動きが落ち着くのを待ってから比べる）。 */
async function leftGap(page: Page, a: string, b: string): Promise<number> {
  const [boxA, boxB] = await Promise.all([card(page, a).boundingBox(), card(page, b).boundingBox()]);
  return boxA && boxB ? Math.abs(boxA.x - boxB.x) : Infinity;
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

test("プロジェクトメニューから新しい出発点を作ると、既存のルートの下に重ならずに並び、開いた状態になる", async ({ page }) => {
  await page.locator(".project-menu__button").click();
  await page.getByRole("button", { name: "新しい出発点を作る" }).click();
  await expect(dialog(page).getByRole("heading", { name: "出発点を作る" })).toBeVisible();
  await expect(dialog(page)).not.toContainText("考察がまだです");
  await fillAndCreate(page, "検索を足す", "retrieval", "外部知識を使う系統を別に始める", "出発点を作る");
  await expect(openPage(page, "0005")).toBeVisible();

  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.locator(".open-card")).toHaveCount(0);
  await expect.poll(() => leftGap(page, "0001", "0005")).toBeLessThan(2);
  const newBox = await card(page, "0005").boundingBox();
  if (!newBox) throw new Error("no box");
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

const slot = (page: Page) => page.getByRole("button", { name: "新しい出発点", exact: true });

test("木の下、ルートの列に「新しい出発点」の枠がある", async ({ page }) => {
  await expect(slot(page)).toBeVisible();
  const box = await slot(page).boundingBox();
  const rootBox = await card(page, "0001").boundingBox();
  if (!box || !rootBox) throw new Error("no box");
  expect(Math.abs(box.x - rootBox.x)).toBeLessThan(2);
  const bottom = Math.max(...(await cardRects(page)).map((r) => r.y + r.height));
  expect(box.y).toBeGreaterThan(bottom);
});

test("「新しい出発点」から出発点を作れる。config.yaml は既存の実験をコピーでき、枠はその下へ移る", async ({ page }) => {
  await slot(page).click();
  const form = dialog(page);
  await expect(form.getByRole("heading", { name: "出発点を作る" })).toBeVisible();
  await expect(form).not.toContainText("考察がまだです");
  await expect(form.getByLabel("config.yaml")).toHaveValue("");
  await form.getByLabel("config.yaml").selectOption("0002");
  await fillAndCreate(page, "新しいデータで測り直す", "new-data", "新しいデータが届いたので、0002 の設定のまま測り直す", "出発点を作る");

  const page5 = openPage(page, "0005");
  await expect(page5).toBeVisible();
  await expect(page5.locator(".node-header__kind")).toHaveText("出発点");
  await expect(page5).toContainText("なぜここから始めるか");
  await expect(page5.locator("#field-question")).toHaveValue("新しいデータが届いたので、0002 の設定のまま測り直す");
  await expect(page5).toContainText("JSONの配列で出力");
  // 実験ではないので、予測・結果・考察の欄は無い
  await expect(page5.locator("#field-prediction, #field-discussion")).toHaveCount(0);
  // コピー元（考察がまだの 0002）にはスキップも負債も付かない
  await expect(debtCount(page)).toHaveText("0");

  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.locator(".open-card")).toHaveCount(0);
  await expect.poll(() => leftGap(page, "0001", "0005")).toBeLessThan(2);
  await expect
    .poll(async () => {
      const [newBox, slotBox] = await Promise.all([card(page, "0005").boundingBox(), slot(page).boundingBox()]);
      return newBox && slotBox ? slotBox.y - (newBox.y + newBox.height) : -1;
    })
    .toBeGreaterThan(0);
});

test("新しい出発点の config.yaml は、選ばなければ雛形から", async ({ page }) => {
  await slot(page).click();
  await fillAndCreate(page, "検索を足す", "retrieval", "外部知識を使う系統を別に始める", "出発点を作る");
  await expect(openPage(page, "0005")).toBeVisible();
  await expect(openPage(page, "0005")).not.toContainText("JSONの配列で出力");
});

/** 「新しい出発点」から出発点を作って、そのカードを閉じる。 */
async function createStart(page: Page, title: string, slug: string, why: string) {
  await slot(page).click();
  await fillAndCreate(page, title, slug, why, "出発点を作る");
  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.locator(".open-card")).toHaveCount(0);
}

test("出発点の＋からは、ゲートなしで最初の実験を作れる。条件は出発点からコピーされる", async ({ page }) => {
  await createStart(page, "新しいデータで測り直す", "new-data", "新しいデータが届いた");
  await expect(card(page, "0005")).toHaveClass(/is-start/);
  await expect(card(page, "0005")).toContainText("まだ実験はありません");

  await plus(page, "0005").click();
  const form = dialog(page);
  await expect(form.getByRole("heading", { name: "実験を作る" })).toBeVisible();
  await expect(form).toContainText("出発点 0005");
  await expect(form).toContainText("出発点 0005 の config.yaml をコピーします。");
  await form.getByLabel("タイトル").fill("ベースライン");
  await form.getByLabel(/フォルダ名/).fill("baseline-new");
  await form.getByLabel(/最初の判断/).fill("まず今の設定で測る");
  await form.getByRole("button", { name: "実験を作る" }).click();
  await expect(dialog(page)).toHaveCount(0);

  const page6 = openPage(page, "0006");
  await expect(page6).toBeVisible();
  await expect(page6).toContainText("出発点 0005 からの判断");
  // 新しい実験の条件の欄は空。＋で条件の差分を足すと、出発点と同じ設定だとわかる
  const conditions = page6.getByRole("region", { name: "条件", exact: true });
  await conditions.getByRole("button", { name: "条件にブロックを足す" }).click();
  await conditions.getByRole("button", { name: "条件の差分（config.yaml）" }).click();
  await expect(page6).toContainText("出発点 0005 との差分");
  await expect(page6).toContainText("親と同じ設定です。");
  await expect(debtCount(page)).toHaveText("0");

  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(card(page, "0005")).toContainText("実験 1：考察済み 0");
});
