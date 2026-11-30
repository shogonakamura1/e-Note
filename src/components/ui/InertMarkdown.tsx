/**
 * 外部（AI）が書いた Markdown の表示。react-markdown で安全に描画し（生 HTML は描画しない）、
 * リンクはクリックしても遷移しない・外部の画像は読み込まない（WebView が外へ飛ぶと戻れないため）。
 */
import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

function InertLink({ href, children }: ComponentPropsWithoutRef<"a">) {
  return (
    <span className="md-link" title={href ? `リンク先（アプリ内では開きません）：${href}` : undefined}>
      {children}
    </span>
  );
}

function InertImage({ alt, src }: ComponentPropsWithoutRef<"img">) {
  return (
    <span className="md-image" title={typeof src === "string" ? src : undefined}>
      画像：{alt || "（説明なし）"}
    </span>
  );
}

const MARKDOWN_COMPONENTS: Components = { a: InertLink, img: InertImage };

export interface InertMarkdownProps {
  children: string;
  className?: string;
}

export function InertMarkdown({ children, className = "markdown" }: InertMarkdownProps) {
  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
