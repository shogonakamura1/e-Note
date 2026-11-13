/**
 * 書いた文章が消える経路をふさぐ：終了時の保存待ち、保存できないときは先へ進まない、
 * 衝突中・明示保存の編集中は「保存できていない」、ロックに間に合わなかった入力、未保存の印。
 */
import { expect, test, type Page } from "@playwright/test";
import { addRun, dialog, openSample, savedSection, selectNode, treeCard } from "./helpers";

interface ExitMock {
  requestExit(): Promise<boolean>;
  failWrites(on: boolean): void;
  editSection(nodeId: string, section: string, content: string): Promise<void>;
}
type ExitWindow = Window & { __enoteMock: ExitMock; __exitAnswer?: Promise<boolean> };

/** 赤ボタン・⌘Q を模す。答えは後で exitAnswer() で受け取る。 */
async function requestExit(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as ExitWindow;
    w.__exitAnswer = w.__enoteMock.requestExit();
  });
}

async function exitAnswer(page: Page): Promise<boolean | undefined> {
  return page.evaluate(() => (window as unknown as ExitWindow).__exitAnswer);
}

async function failWrites(page: Page, on: boolean): Promise<void> {
  await page.evaluate((v) => (window as unknown as ExitWindow).__enoteMock.failWrites(v), on);
}

async function editExternally(page: Page, nodeId: string, section: string, content: string): Promise<void> {
  await page.evaluate(
    ([id, key, text]) => (window as unknown as ExitWindow).__enoteMock.editSection(id, key, text),
    [nodeId, section, content] as const,
  );
}

const toast = (page: Page) => page.locator(".toast--error").last();

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("自動保存を待たずに終了しても、打った内容は保存されてから終了する", async ({ page }) => {
  await selectNode(page, "0003");
  await page.locator("#field-question").fill("終了直前に書いた問い");
  await requestExit(page);
  expect(await exitAnswer(page)).toBe(true);
  expect(await savedSection(page, "0003", "question")).toBe("終了直前に書いた問い");
  await expect(dialog(page)).toHaveCount(0);
});

test("衝突中の欄が残っていると終了前に確認が出て、「戻って確認する」で終了しない", async ({ page }) => {
  await selectNode(page, "0003");
  await page.locator("#field-gap").fill("自分の書きかけ");
  await editExternally(page, "0003", "gap", "AI が書いた内容");
  await expect(page.locator(".conflict")).toBeVisible();

  await requestExit(page);
  await expect(dialog(page).getByRole("heading", { name: "保存されていない入力があります" })).toBeVisible();
  await expect(dialog(page)).toContainText("予測とのズレ");
  await dialog(page).getByRole("button", { name: "戻って確認する" }).click();
  expect(await exitAnswer(page)).toBe(false);
  await expect(page.locator("#field-gap")).toHaveValue("自分の書きかけ");
});

test("確認で「保存せずに終了」を選ぶと終了してよいと返す", async ({ page }) => {
  await selectNode(page, "0003");
  await page.getByRole("button", { name: "config.yaml を編集" }).click();
  const editor = page.getByRole("textbox", { name: "config.yaml" });
  await editor.fill(`${await editor.inputValue()}# 書きかけ\n`);

  await requestExit(page);
  await expect(dialog(page)).toContainText("config.yaml の編集が保存されていません");
  await dialog(page).getByRole("button", { name: "保存せずに終了" }).click();
  expect(await exitAnswer(page)).toBe(true);
});

test("衝突中の欄があると別のノードへ移らず、どの欄かを知らせる", async ({ page }) => {
  await selectNode(page, "0003");
  await page.locator("#field-gap").fill("自分の書きかけ");
  await editExternally(page, "0003", "gap", "AI が書いた内容");
  await expect(page.locator(".conflict")).toBeVisible();

  await treeCard(page, "0001").click();
  await expect(toast(page)).toContainText("予測とのズレ");
  await expect(page.locator('.node-page[aria-label^="0003 "]')).toBeVisible();
  await expect(page.locator("#field-gap")).toHaveValue("自分の書きかけ");
});

test("config.yaml を編集したまま別のノードへ移ろうとすると止まる", async ({ page }) => {
  await selectNode(page, "0003");
  await page.getByRole("button", { name: "config.yaml を編集" }).click();
  const editor = page.getByRole("textbox", { name: "config.yaml" });
  await editor.fill(`${await editor.inputValue()}# 書きかけ\n`);

  await treeCard(page, "0001").click();
  await expect(toast(page)).toContainText("config.yaml の編集が保存されていません");
  await expect(page.locator('.node-page[aria-label^="0003 "]')).toBeVisible();
  await expect(editor).toHaveValue(/# 書きかけ/);
});

test("保存に失敗した欄には「未保存」の印が出て、移動は止まり、印を押すと保存し直せる", async ({ page }) => {
  await selectNode(page, "0003");
  await failWrites(page, true);
  await page.locator("#field-question").fill("保存に失敗する問い");
  await page.locator("#field-question").blur();
  const mark = page.getByRole("button", { name: /未保存/ });
  await expect(mark).toBeVisible();

  await treeCard(page, "0001").click();
  await expect(toast(page)).toContainText("保存されていない入力があるので");
  await expect(page.locator('.node-page[aria-label^="0003 "]')).toBeVisible();

  await failWrites(page, false);
  await mark.click();
  await expect(mark).toHaveCount(0);
  expect(await savedSection(page, "0003", "question")).toBe("保存に失敗する問い");
  await selectNode(page, "0001");
});

test("予測を打っている最中にロックされたら、保存は送らず、間に合わなかった入力を薄く残す", async ({ page }) => {
  await selectNode(page, "0003");
  const prediction = page.locator("#field-prediction");
  await prediction.fill("ばらつきは小さくなるが、平均の正解率はほぼ変わらない。加えて書きかけ");
  await addRun(page, "0003");

  await expect(page.locator("#field-prediction")).toHaveAttribute("aria-readonly", "true");
  const late = page.getByRole("note", { name: "ロックに間に合わなかった入力" });
  await expect(late).toContainText("加えて書きかけ");
  await page.waitForTimeout(1000);
  await expect(page.locator(".toast--error")).toHaveCount(0);
  expect(await savedSection(page, "0003", "prediction")).toBe("ばらつきは小さくなるが、平均の正解率はほぼ変わらない。");
  // 読み取り専用の予測欄には名前がある
  await expect(page.getByRole("textbox", { name: "予測", exact: true })).toBeVisible();
});

test("モーダルの textarea で変換中に Esc を押しても、モーダルは閉じない", async ({ page }) => {
  await selectNode(page, "0002");
  await page.getByRole("button", { name: "子ノードを作る" }).click();
  await dialog(page).getByRole("button", { name: "理由を書いてスキップ" }).click();
  const reason = dialog(page).getByLabel(/考察を書かない理由/);
  await reason.click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "りゆう", selectionStart: 3, selectionEnd: 3 });
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", windowsVirtualKeyCode: 229, key: "Escape", code: "Escape" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", windowsVirtualKeyCode: 229, key: "Escape", code: "Escape" });
  // Chrome は変換中の Esc で閉じる要求を出さないが、WebKit が出す場合に備えて、閉じる要求（cancel）を直接送る
  await page.evaluate(() => document.querySelector("dialog[open]")?.dispatchEvent(new Event("cancel", { cancelable: true })));
  await expect(dialog(page)).toHaveCount(1);
  await cdp.send("Input.insertText", { text: "理由" });
  await expect(reason).toHaveValue("理由");
});

test("作成の流れを閉じると、始めたボタンへフォーカスが戻る", async ({ page }) => {
  await selectNode(page, "0002");
  const create = page.getByRole("button", { name: "子ノードを作る" });
  await create.click();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(create).toBeFocused();
});
