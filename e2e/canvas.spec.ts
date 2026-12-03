/**
 * キャンバスとカード（docs/architecture.md 6.4）：開く・閉じる、保存待ち、開いたカードの中の操作を
 * キャンバスに奪われないこと、重ならない配置、キーボード移動、概要の中身。
 */
import { expect, test, type Page } from "@playwright/test";
import { addRun, card, closeOpenCard, openPage, openSample, selectNode, textField, tryOpenCard } from "./helpers";

interface Rect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

async function nodeRects(page: Page): Promise<Rect[]> {
  return page.locator(".react-flow__node").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.getAttribute("data-id") ?? "", x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
}

function expectNoOverlap(rects: readonly Rect[]) {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap, `${a.id} と ${b.id} が重なっている`).toBe(false);
    }
  }
}

const viewportTransform = (page: Page) =>
  page.locator(".react-flow__viewport").evaluate((el) => (el as HTMLElement).style.transform);

/** キャンバスの何もない所（カードもエッジもない点）。 */
async function emptyPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const canvas = document.querySelector(".canvas")?.getBoundingClientRect();
    if (!canvas) return null;
    for (let y = canvas.bottom - 40; y > canvas.top + 20; y -= 37) {
      for (let x = canvas.left + 20; x < canvas.right - 120; x += 41) {
        const el = document.elementFromPoint(x, y);
        if (el?.classList.contains("react-flow__pane")) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error("空き所が見つからない");
  return point;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** キャンバスと、並んでいるカード（と新しい出発点の枠）全体の画面上の矩形。 */
async function treeAndCanvas(page: Page): Promise<{ canvas: Box; tree: Box }> {
  return page.evaluate(() => {
    const c = document.querySelector(".canvas")?.getBoundingClientRect();
    if (!c) throw new Error("no canvas");
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    // 「全体」はカードと、木の下の「新しい出発点」の枠
    for (const el of document.querySelectorAll(".react-flow__node, .new-root-slot")) {
      const r = el.getBoundingClientRect();
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
    return {
      canvas: { left: c.left, top: c.top, width: c.width, height: c.height },
      tree: { left, top, width: right - left, height: bottom - top },
    };
  });
}

async function dragPane(page: Page, dx: number, dy: number): Promise<void> {
  const p = await emptyPoint(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + dx, p.y + dy, { steps: 5 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("閉じたカードをクリックするとその場で開き、「閉じる」で閉じてフォーカスがカードに戻る", async ({ page }) => {
  await expect(page.locator(".open-card")).toHaveCount(0);
  await card(page, "0002").click();
  await expect(openPage(page, "0002")).toBeVisible();
  // 開いたカードは等倍に寄せる
  await expect.poll(() => viewportTransform(page)).toMatch(/scale\(1\)$/);

  await closeOpenCard(page);
  await expect(card(page, "0002")).toBeFocused();
});

test("Esc（入力欄の外）とキャンバスの空き所クリックで閉じる。入力欄の中の Esc では閉じない", async ({ page }) => {
  await card(page, "0003").click();
  await page.locator("#field-question").click();
  await page.keyboard.press("Escape");
  await expect(openPage(page, "0003")).toBeVisible();

  await page.locator(".node-header__id").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".open-card")).toHaveCount(0);

  await selectNode(page, "0003");
  const point = await emptyPoint(page);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator(".open-card")).toHaveCount(0);
});

test("保存できていない入力があると、閉じない・別のカードも開かない", async ({ page }) => {
  await selectNode(page, "0003");
  await page.getByRole("button", { name: "config.yaml を編集" }).click();
  const editor = page.getByRole("textbox", { name: "config.yaml" });
  await editor.fill(`${await editor.inputValue()}# 書きかけ\n`);

  await page.locator(".open-card").getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.locator(".toast--error").last()).toContainText("config.yaml の編集が保存されていません");
  await expect(openPage(page, "0003")).toBeVisible();

  await tryOpenCard(page, "0001");
  await expect(openPage(page, "0003")).toBeVisible();
  await expect(editor).toHaveValue(/# 書きかけ/);
});

test("開いたカードの中でスクロールしても、文字を選択するドラッグをしても、キャンバスは動かない", async ({ page }) => {
  await card(page, "0002").click();
  await expect(openPage(page, "0002")).toBeVisible();
  await page.waitForTimeout(400);
  const before = await viewportTransform(page);
  const scroller = page.locator(".open-card__scroll");
  const box = await scroller.boundingBox();
  if (!box) throw new Error("no scroller");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await viewportTransform(page)).toBe(before);

  const text = page.locator("#field-question");
  const t = await text.boundingBox();
  if (!t) throw new Error("no field");
  await page.mouse.move(t.x + 4, t.y + 10);
  await page.mouse.down();
  await page.mouse.move(t.x + 200, t.y + 12, { steps: 8 });
  await page.mouse.up();
  expect(await viewportTransform(page)).toBe(before);
});

test("キャンバスの空き所でホイールを回すと（Ctrl なしで）拡大縮小する", async ({ page }) => {
  const scale = async () => Number((await viewportTransform(page)).match(/scale\(([\d.]+)\)/)?.[1]);
  const p = await emptyPoint(page);
  await page.mouse.move(p.x, p.y);
  const before = await scale();
  await page.mouse.wheel(0, -300);
  await expect.poll(scale).toBeGreaterThan(before);
  const zoomedIn = await scale();
  await page.mouse.wheel(0, 300);
  await expect.poll(scale).toBeLessThan(zoomedIn);
});

test("長いタイトルは切らずに折り返す（開いたカードの欄も、閉じたカードも）。改行は空白にする", async ({ page }) => {
  const long = "条件を少しずつ変えながら確かめる長いタイトル".repeat(4);
  const fits = (el: Element) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
  await card(page, "0002").click();
  const field = openPage(page, "0002").getByLabel("タイトル", { exact: true });
  await field.fill("改行を\n含む");
  await expect(field).toHaveValue("改行を 含む");
  await field.fill(long);
  await field.press("Enter");
  await expect.poll(() => field.evaluate(fits)).toBe(true);
  await closeOpenCard(page);
  const title = card(page, "0002").locator(".closed-card__title");
  await expect(title).toHaveText(long);
  expect(await title.evaluate(fits)).toBe(true);
});

for (const size of [
  { width: 1440, height: 900 },
  { width: 820, height: 620 },
]) {
  test(`縮小は、木の全体が画面の半分くらいに見えるところまで。そのとき木は真ん中に来る（${size.width}×${size.height}）`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.locator(".canvas.is-settled").waitFor();
    const p = await emptyPoint(page);
    await page.mouse.move(p.x, p.y);
    for (let i = 0; i < 15; i += 1) await page.mouse.wheel(0, 400);
    const { canvas, tree } = await treeAndCanvas(page);
    const fill = Math.max(tree.width / canvas.width, tree.height / canvas.height);
    expect(fill).toBeGreaterThan(0.45);
    expect(fill).toBeLessThan(0.55);
    expect(Math.abs(tree.left + tree.width / 2 - (canvas.left + canvas.width / 2))).toBeLessThan(canvas.width * 0.03);
    expect(Math.abs(tree.top + tree.height / 2 - (canvas.top + canvas.height / 2))).toBeLessThan(canvas.height * 0.03);
  });
}

test("木から離れた何もない所までは動かせない（木の端は画面の真ん中より外へ出ない）", async ({ page }) => {
  const moves: Array<[number, number, (c: Box, t: Box) => void]> = [
    [-700, 0, (c, t) => expect(t.left + t.width).toBeGreaterThanOrEqual(c.left + c.width / 2 - 1)],
    [700, 0, (c, t) => expect(t.left).toBeLessThanOrEqual(c.left + c.width / 2 + 1)],
    [0, -500, (c, t) => expect(t.top + t.height).toBeGreaterThanOrEqual(c.top + c.height / 2 - 1)],
    [0, 500, (c, t) => expect(t.top).toBeLessThanOrEqual(c.top + c.height / 2 + 1)],
  ];
  for (const [dx, dy, check] of moves) {
    for (let i = 0; i < 4; i += 1) await dragPane(page, dx, dy);
    const { canvas, tree } = await treeAndCanvas(page);
    check(canvas, tree);
  }
});

test("動かしている間だけ、右下に全体の中のどこを見ているかの小さな地図が出る", async ({ page }) => {
  const map = page.locator(".canvas-minimap");
  await expect(map).not.toHaveClass(/is-visible/);
  // カードを開いたときの自動の移動では出さない
  await card(page, "0002").click();
  await expect(openPage(page, "0002")).toBeVisible();
  await page.waitForTimeout(400);
  await expect(map).not.toHaveClass(/is-visible/);
  await closeOpenCard(page);

  const p = await emptyPoint(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 60, p.y - 30, { steps: 4 });
  await expect(map).toHaveClass(/is-visible/);
  const { canvas } = await treeAndCanvas(page);
  const box = await map.boundingBox();
  if (!box) throw new Error("no minimap");
  expect(canvas.left + canvas.width - (box.x + box.width)).toBeLessThan(40);
  expect(canvas.top + canvas.height - (box.y + box.height)).toBeLessThan(40);
  expect(box.width).toBeLessThan(220);
  await page.mouse.up();
  await expect(map).not.toHaveClass(/is-visible/, { timeout: 3000 });

  const q = await emptyPoint(page);
  await page.mouse.move(q.x, q.y);
  await page.mouse.wheel(0, -120);
  await expect(map).toHaveClass(/is-visible/);
});

test("入力欄で Backspace / Delete を押してもカードは消えず、打った文字だけが消える", async ({ page }) => {
  await selectNode(page, "0003");
  const field = page.locator("#field-question");
  await field.click();
  // 折り返しのある textarea では End が行末止まりなので、本文の末尾にカーソルを置く
  await field.evaluate((el) => {
    const t = el as HTMLTextAreaElement;
    t.setSelectionRange(t.value.length, t.value.length);
  });
  await field.press("Backspace");
  await field.press("Backspace");
  await field.press("Delete"); // 末尾なので何も消えない
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  await expect(openPage(page, "0003")).toBeVisible();
  await expect(field).toHaveValue("temperatureを0.7から0.2に下げると、seed間のばらつきは小さくなる");
});

test("閉じた状態でも、開いた状態でも、カード同士が重ならない", async ({ page }) => {
  expectNoOverlap(await nodeRects(page));
  for (const id of ["0001", "0002", "0003", "0004"]) {
    await selectNode(page, id);
    await page.waitForTimeout(350);
    expectNoOverlap(await nodeRects(page));
  }
});

test("キーボード：← 親、→ 最初の子、↑↓ 兄弟、Enter で開く", async ({ page }) => {
  await card(page, "0001").focus();
  await page.keyboard.press("ArrowRight");
  await expect(card(page, "0002")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card(page, "0003")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card(page, "0004")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(card(page, "0003")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(card(page, "0001")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(openPage(page, "0001")).toBeVisible();
});

test("閉じたカードの概要に、親から変えたキーと値・問い・結果・印が出る", async ({ page }) => {
  const c3 = card(page, "0003");
  await expect(c3.locator(".card-cond").first()).toContainText("temperature");
  await expect(c3.locator(".card-cond").first()).toContainText("0.7 → 0.2");
  await expect(c3.locator(".card-cond--env")).toContainText("git_commit");
  await expect(c3).toContainText("seed間のばらつき");
  await expect(c3).toContainText("結果なし");
  const c2 = card(page, "0002");
  await expect(c2).toContainText("exact_match");
  await expect(c2).toContainText("0.68");
  await expect(c2).toContainText("考察まだ");
  await expect(card(page, "0001")).toContainText("qwen3-32b");
});

test("開いたカードの中で書いている途中に外部の更新や並べ直しが起きても、入力とフォーカスは途切れない", async ({ page }) => {
  await selectNode(page, "0003");
  const field = await textField(page, "gap");
  await field.click();
  await page.keyboard.type("書きかけ");
  // 並べ直し・スナップショットの更新のあいだに一瞬でもフォーカスが外れたら数える
  // React Flow が開いたカードを測り直しのために隠す（visibility: hidden）と、入力中の欄からフォーカスが外れる
  await field.evaluate((el) => {
    const w = window as unknown as { __blurs: number; __hidden: number };
    w.__blurs = 0;
    w.__hidden = 0;
    el.addEventListener("blur", () => (w.__blurs += 1));
    const node = el.closest<HTMLElement>(".react-flow__node");
    if (!node) return;
    new MutationObserver(() => {
      if (node.style.visibility === "hidden") w.__hidden += 1;
    }).observe(node, { attributes: true, attributeFilter: ["style"] });
  });
  await addRun(page, "0001");
  await addRun(page, "0002");
  await page.waitForTimeout(300);
  const counts = await page.evaluate(() => {
    const w = window as unknown as { __blurs: number; __hidden: number };
    return { __blurs: w.__blurs, __hidden: w.__hidden };
  });
  expect(counts.__hidden, "開いたカードが隠された回数").toBe(0);
  expect(counts.__blurs, "フォーカスが外れた回数").toBe(0);
  await expect(field).toBeFocused();
  await page.keyboard.type("の続き");
  await expect(field).toHaveValue("書きかけの続き");
});

test("実験のカードは青、issue のカードは赤のアクセント（上端の線）", async ({ page }) => {
  await openSample(page);
  const topColor = (id: string) =>
    page.locator(`[data-card-id="${id}"]`).evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(await topColor("0002")).toBe("rgb(47, 95, 179)");
  expect(await topColor("0004")).toBe("rgb(192, 48, 74)");
});
