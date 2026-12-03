/**
 * 日本語入力（IME）を壊さないこと。Chrome の CDP で変換中の状態を作って確かめる。
 * WKWebView 固有の挙動（確定 Enter で isComposing が false になる）は実機でしか確かめられない。
 */
import { expect, test } from "@playwright/test";
import { openSample, savedSection, selectNode, textField } from "./helpers";

test("変換中は保存せず、確定後に保存する", async ({ page }) => {
  await openSample(page);
  await selectNode(page, "0003");
  const field = await textField(page, "gap");
  await field.click();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "こうさつ", selectionStart: 4, selectionEnd: 4 });
  await expect(field).toHaveValue("こうさつ");

  // 自動保存の待ち時間（800ms）を過ぎても、変換中は保存しない
  await page.waitForTimeout(1200);
  expect(await savedSection(page, "0003", "gap")).toBe("");

  await cdp.send("Input.insertText", { text: "考察" });
  await expect(field).toHaveValue("考察");
  await expect.poll(() => savedSection(page, "0003", "gap"), { timeout: 3000 }).toBe("考察");
});

test("変換中に外部で同じ欄が変わっても差し替えず、確定後にどちらを残すか選ばせる", async ({ page }) => {
  await openSample(page);
  await selectNode(page, "0003");
  const field = await textField(page, "gap");
  await field.click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "よそく", selectionStart: 3, selectionEnd: 3 });

  await page.evaluate(() =>
    (window as unknown as { __enoteMock: { editSection(a: string, b: string, c: string): Promise<void> } }).__enoteMock.editSection(
      "0003",
      "gap",
      "AI が書いた内容",
    ),
  );
  await page.waitForTimeout(300);
  await expect(field).toHaveValue("よそく");

  await cdp.send("Input.insertText", { text: "予測" });
  await expect(field).toHaveValue("予測");
  await expect(page.locator(".conflict")).toContainText("AI が書いた内容");
  // 選ぶまでは上書き保存しない
  await page.waitForTimeout(1200);
  expect(await savedSection(page, "0003", "gap")).toBe("AI が書いた内容");

  await page.getByRole("button", { name: "いまの入力で上書きする" }).click();
  await expect.poll(() => savedSection(page, "0003", "gap"), { timeout: 3000 }).toBe("予測");
});

test("変換確定の Enter で、タイトル欄が確定・送信されない", async ({ page }) => {
  await openSample(page);
  await selectNode(page, "0003");
  const title = page.getByLabel("タイトル");
  await title.click();
  await title.press("End");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "て", selectionStart: 1, selectionEnd: 1 });
  // 変換中の Enter（keyCode 229）
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", windowsVirtualKeyCode: 229, key: "Enter", code: "Enter" });
  await expect(title).toBeFocused();
  await cdp.send("Input.insertText", { text: "手" });
  await expect(title).toHaveValue("temperatureを下げる手");
});
