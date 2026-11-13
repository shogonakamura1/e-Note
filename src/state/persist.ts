/** 画面の小さな好み（ツリー幅・最後に選んだノード）を localStorage に覚える。失敗しても動く。 */

const TREE_WIDTH_KEY = "enote:tree-width";
const TREE_COLLAPSED_KEY = "enote:tree-collapsed";
const selectedKey = (root: string) => `enote:selected:${root}`;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // 保存できない環境（プライベートモード等）では覚えないだけ
  }
}

export function loadTreeWidth(fallback: number): number {
  const n = Number(read(TREE_WIDTH_KEY));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function saveTreeWidth(width: number): void {
  write(TREE_WIDTH_KEY, String(Math.round(width)));
}

export function loadTreeCollapsed(): boolean {
  return read(TREE_COLLAPSED_KEY) === "1";
}

export function saveTreeCollapsed(collapsed: boolean): void {
  write(TREE_COLLAPSED_KEY, collapsed ? "1" : null);
}

export function loadSelected(root: string): string | null {
  return read(selectedKey(root));
}

export function saveSelected(root: string, id: string | null): void {
  write(selectedKey(root), id);
}
