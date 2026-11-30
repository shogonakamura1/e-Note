/** 画面の小さな好み（最後に開いていたカード）を localStorage に覚える。失敗しても動く。 */

const openedKey = (root: string) => `enote:opened:${root}`;
const lastOpenedKey = (root: string) => `enote:last-opened:${root}`;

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

/** いま開いているカード（閉じていれば null）。次にプロジェクトを開いたとき、このカードを開いて始める。 */
export function loadOpened(root: string): string | null {
  return read(openedKey(root));
}

export function saveOpened(root: string, id: string | null): void {
  write(openedKey(root), id);
}

/** 最後に開いたカード（閉じても残る。書き出しの対象）。 */
export function loadLastOpened(root: string): string | null {
  return read(lastOpenedKey(root));
}

export function saveLastOpened(root: string, id: string | null): void {
  write(lastOpenedKey(root), id);
}
