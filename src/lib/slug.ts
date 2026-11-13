/** ノードフォルダ名のスラッグ。Rust 側の検証と同じ規則。 */

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function isValidSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug);
}

/**
 * タイトルから候補を作る。ASCII 英数字以外は `-` にまとめ、小文字化し、40文字で切る。
 * 日本語だけのタイトルなど候補が作れないときは空文字を返す（人間が入力する）。
 */
export function suggestSlug(title: string): string {
  const collapsed = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return collapsed.slice(0, 40).replace(/-+$/, "");
}
