/**
 * キャンバス版のレビューで出た指摘の回帰テスト：一時的に読めなくなったノードの下書き、カードの外で離すドラッグ、
 * 画面に収まる寄せ直し、開いたあとのフォーカス、外部での並び替え中の入力。
 */
import { expect, test, type Page } from "@playwright/test";
import { card, dialog, openPage, openSample, selectNode, textField } from "./helpers";

interface ReviewMock {
  breakNode(id: string): Promise<void>;
  repairNode(id: string): Promise<void>;
  setParent(id: string, parent: string | null): Promise<void>;
  requestExit(): Promise<boolean>;
}
type ReviewWindow = Window & { __enoteMock: ReviewMock; __exit?: Promise<boolean>; __blurs?: number; __hidden?: number };

/** 外部の変更を模す（src/mocks/mockControls.ts）。 */
async function breakNode(page: Page, id: string): Promise<void> {
  await page.evaluate((nodeId) => (window as unknown as ReviewWindow).__enoteMock.breakNode(nodeId), id);
}

async function repairNode(page: Page, id: string): Promise<void> {
  await page.evaluate((nodeId) => (window as unknown as ReviewWindow).__enoteMock.repairNode(nodeId), id);
}

async function setParent(page: Page, id: string, parent: string | null): Promise<void> {
  await page.evaluate(([nodeId, p]) => (window as unknown as ReviewWindow).__enoteMock.setParent(nodeId, p), [id, parent] as const);
}

async function canvasRect(page: Page) {
  const box = await page.locator(".canvas").boundingBox();
  if (!box) throw new Error("no canvas");
  return box;
}

async function expectOpenCardInside(page: Page) {
  const c = await canvasRect(page);
  const b = await page.locator(".canvas-card.is-open").boundingBox();
  if (!b) throw new Error("no open card");
  expect(b.x).toBeGreaterThanOrEqual(c.x - 1);
  expect(b.y).toBeGreaterThanOrEqual(c.y - 1);
  expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(c.y + c.height + 1);
}

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("書きかけのノードが外部の変更で一時的に読めなくなっても、下書きは残り、戻ったらカードが開き直す", async ({ page }) => {
  await selectNode(page, "0003");
  await (await textField(page, "gap")).click();
  await page.keyboard.type("自動保存の前の書きかけ");
  await breakNode(page, "0003");

  await expect(openPage(page, "0003")).toHaveCount(0);
  const button = page.getByRole("button", { name: /保存できなかった入力 1 件/ });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator(".orphan-item")).toContainText("自動保存の前の書きかけ");
  await page.keyboard.press("Escape");

  await repairNode(page, "0003");
  await expect(openPage(page, "0003")).toBeVisible();
  await expect(page.getByRole("note", { name: "保存できなかった入力" })).toContainText("自動保存の前の書きかけ");

  await page.evaluate(() => {
    const w = window as unknown as ReviewWindow;
    w.__exit = w.__enoteMock.requestExit();
  });
  await expect(dialog(page)).toContainText("保存できなかった入力が 1 件");
});

test("開いたカードの中で文字を選択してカードの外で離しても、カードは閉じず選択も残る", async ({ page }) => {
  await selectNode(page, "0002");
  await page.waitForTimeout(400);
  const field = page.locator("#field-question");
  const f = await field.boundingBox();
  const cardBox = await page.locator(".canvas-card.is-open").boundingBox();
  if (!f || !cardBox) throw new Error("no box");
  await page.mouse.move(f.x + 6, f.y + 12);
  await page.mouse.down();
  await page.mouse.move(cardBox.x + cardBox.width + 60, f.y + 14, { steps: 10 });
  await page.mouse.up();
  await expect(openPage(page, "0002")).toBeVisible();
  const selected = await field.evaluate((el) => {
    const t = el as HTMLTextAreaElement;
    return t.selectionEnd - t.selectionStart;
  });
  expect(selected).toBeGreaterThan(0);
});

test("開いたあとにウィンドウを狭めても、開いたカードは画面に収まる", async ({ page }) => {
  await selectNode(page, "0002");
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.waitForTimeout(700);
  await expectOpenCardInside(page);
});

test("短いカードに長文を書き足して大きくなっても、開いたカードは画面に収まる", async ({ page }) => {
  await selectNode(page, "0004");
  await page.waitForTimeout(400);
  const field = page.locator("#field-question");
  await field.click();
  await field.evaluate((el) => {
    const t = el as HTMLTextAreaElement;
    t.setSelectionRange(t.value.length, t.value.length);
  });
  for (let i = 0; i < 14; i += 1) await page.keyboard.press("Enter");
  await page.keyboard.type("ここまで書き足した");
  await page.waitForTimeout(700);
  await expectOpenCardInside(page);
  await expect(field).toBeFocused();
});

test("Enter でカードを開くと、フォーカスは開いたカードの中にある", async ({ page }) => {
  await card(page, "0002").focus();
  await page.keyboard.press("Enter");
  await expect(openPage(page, "0002")).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest(".open-card")))).toBe(true);
});

test("外部で parent が書き換わって並び順が変わっても、開いたカードの入力欄からフォーカスが外れない", async ({ page }) => {
  await selectNode(page, "0003");
  const field = await textField(page, "gap");
  await field.click();
  await page.keyboard.type("並び替えの最中");
  await field.evaluate((el) => {
    const w = window as unknown as ReviewWindow;
    w.__blurs = 0;
    w.__hidden = 0;
    el.addEventListener("blur", () => (w.__blurs = (w.__blurs ?? 0) + 1));
    const node = el.closest<HTMLElement>(".react-flow__node");
    if (node) {
      new MutationObserver(() => {
        if (node.style.visibility === "hidden") w.__hidden = (w.__hidden ?? 0) + 1;
      }).observe(node, { attributes: true, attributeFilter: ["style"] });
    }
  });
  // 0004 を 0002 の子にする → 深さ優先の並び（0001, 0002, 0004, 0003）が変わる
  await setParent(page, "0004", "0002");
  await page.waitForTimeout(400);
  const counts = await page.evaluate(() => {
    const w = window as unknown as ReviewWindow;
    return { blurs: w.__blurs, hidden: w.__hidden };
  });
  expect(counts).toEqual({ blurs: 0, hidden: 0 });
  await expect(field).toBeFocused();
  await page.keyboard.type("も続けて書ける");
  await expect(field).toHaveValue("並び替えの最中も続けて書ける");
});
