/** 条件（config.yaml）の編集。保存すると親との diff に出る。 */
import { expect, test } from "@playwright/test";
import { openSample, selectNode } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openSample(page);
});

test("config.yaml を編集して保存すると、変えたキーが親との diff に出る", async ({ page }) => {
  await selectNode(page, "0003");
  await page.getByRole("button", { name: "config.yaml を編集" }).click();

  const editor = page.getByRole("textbox", { name: "config.yaml" });
  const before = await editor.inputValue();
  await editor.fill(before.replace("max_tokens: 512", "max_tokens: 1024"));
  await page.getByRole("button", { name: "config.yaml を保存" }).click();

  await expect(editor).toHaveCount(0);
  await expect(page.locator(".diff-entry", { hasText: "generation.max_tokens" })).toContainText("1024");
  await expect(page.locator(".control-band")).toContainText("変更キーが 3 個あります");
});

test("YAML として読めない内容は保存されず、エラーが出て編集を続けられる", async ({ page }) => {
  await selectNode(page, "0003");
  await page.getByRole("button", { name: "config.yaml を編集" }).click();

  const editor = page.getByRole("textbox", { name: "config.yaml" });
  await editor.fill("model:\n  name: [qwen\n");
  await page.getByRole("button", { name: "config.yaml を保存" }).click();

  await expect(page.locator(".config-editor__error")).toBeVisible();
  await expect(editor).toBeVisible();
});
