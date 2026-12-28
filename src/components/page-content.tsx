import "server-only";
import { PortableText, type PortableTextBlock, type PortableTextComponents } from "next-sanity";
import type { Page } from "@/sanity/content";
import { RICH_TEXT, textColorProps } from "@/lib/rich-text";
import { cleanPageCss, sanitizePageHtml } from "@/lib/sanitize";
import { HtmlPage } from "./html-page";

/** A Studio page ready to render: whether it uses HTML & CSS, and whether there's anything in it. */
export function preparePage(page: Page) {
  if (page.format === "html") {
    const html = sanitizePageHtml(page.html);
    // Counts as content once there's visible text or media, not just empty wrappers.
    const filled = /<(img|video|audio|iframe|picture|hr)\b/i.test(html) || html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() !== "";
    return { kind: "html" as const, html, css: cleanPageCss(page.css), filled, showTitle: page.showTitle !== false };
  }
  const body = page.body ?? [];
  const filled = body.some((b) => {
    const block = b as { _type?: string; children?: { text?: string }[] };
    return block._type !== "block" || (block.children ?? []).some((c) => c.text?.trim());
  });
  return { kind: "richText" as const, body, filled, showTitle: true };
}

export type PreparedPage = ReturnType<typeof preparePage>;

const COMPONENTS: PortableTextComponents = {
  marks: { textColor: ({ value, children }) => <span {...textColorProps((value as { color?: unknown } | undefined)?.color)}>{children}</span> },
};

/** The page's content, written in Studio with the text editor or with HTML & CSS. */
export function PageContent({ page }: { page: PreparedPage }) {
  if (page.kind === "html") return <HtmlPage html={page.html} css={page.css} />;
  return (
    <div className={RICH_TEXT}>
      <PortableText value={page.body as PortableTextBlock[]} components={COMPONENTS} />
    </div>
  );
}
