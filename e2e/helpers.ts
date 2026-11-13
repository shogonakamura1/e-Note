import { expect, type Locator, type Page } from "@playwright/test";

/** src/mocks/mockControls.ts の window.__enoteMock（E2E から使う部分）。 */
export interface MockControls {
  addRun(nodeId: string, runName?: string, metrics?: Record<string, number>): Promise<void>;
  editSection(nodeId: string, section: string, content: string): Promise<void>;
  exports(): Array<{ name: string; content: string }>;
  savedSection(nodeId: string, section: string): string | null;
}

type MockWindow = Window & { __enoteMock: MockControls };

export async function openSample(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".node-page")).toBeVisible();
}

export function treeCard(page: Page, id: string): Locator {
  return page.locator(`[data-tree-id="${id}"]`);
}

export async function selectNode(page: Page, id: string): Promise<void> {
  await treeCard(page, id).click();
  await expect(page.locator(`.node-page[aria-label^="${id} "]`)).toBeVisible();
}

export function debtCount(page: Page): Locator {
  return page.getByTestId("debt-count");
}

export function dialog(page: Page): Locator {
  return page.locator("dialog[open]");
}

export async function addRun(page: Page, nodeId: string): Promise<void> {
  await page.evaluate((id) => (window as unknown as MockWindow).__enoteMock.addRun(id, "seed0", { exact_match: 0.6 }), nodeId);
}

export async function savedSection(page: Page, nodeId: string, section: string): Promise<string | null> {
  return page.evaluate(
    ([id, key]) => (window as unknown as MockWindow).__enoteMock.savedSection(id, key),
    [nodeId, section] as const,
  );
}

export async function exportsOf(page: Page): Promise<Array<{ name: string; content: string }>> {
  return page.evaluate(() => (window as unknown as MockWindow).__enoteMock.exports());
}

/** 子ノードの作成フォームを埋めて作る。 */
export async function fillCreateForm(page: Page, title: string, slug: string, rationale: string): Promise<void> {
  const form = dialog(page);
  await form.getByLabel("タイトル").fill(title);
  await form.getByLabel(/フォルダ名/).fill(slug);
  await form.getByLabel(/次の判断/).fill(rationale);
  await form.getByRole("button", { name: "子ノードを作る" }).click();
  await expect(dialog(page)).toHaveCount(0);
}
