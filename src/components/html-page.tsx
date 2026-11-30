"use client";

import { useEffect, useRef } from "react";

/**
 * Defaults inside the page's shadow root. Text color and font are inherited from the portal,
 * and so are its CSS variables, e.g. var(--color-accent) or var(--color-muted).
 */
const BASE_CSS = `
:host { display: block; line-height: 1.6; }
*, *::before, *::after { box-sizing: border-box; }
img, video, iframe { max-width: 100%; }
img, video { height: auto; }
a { color: var(--color-accent); }
`;

/**
 * A custom page written in Studio with HTML & CSS. Rendered inside a shadow root so the
 * page's CSS only styles the page: it can't restyle the portal header/footer, and the
 * portal's styles don't leak in. The HTML arrives already sanitized (lib/sanitize.ts), and
 * the CSS goes in as plain text, so neither can run script.
 */
export function HtmlPage({ html, css }: { html: string; css: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const base = document.createElement("style");
    base.textContent = BASE_CSS;
    const custom = document.createElement("style");
    custom.textContent = css;
    const content = document.createElement("div");
    content.className = "page";
    content.innerHTML = html;
    root.replaceChildren(base, custom, content);
  }, [html, css]);

  return <div ref={ref} className="html-page" />;
}
