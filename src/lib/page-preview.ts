/**
 * Live preview of a page written with HTML & CSS, for the page editors in the portal admin and in
 * Studio. Builds the document shown in a sandboxed frame. Browser only (DOMParser).
 */

/** The portal's built-in colors (globals.css); the chosen theme is layered on top. */
const PORTAL_DEFAULTS = `:root{--color-ink:#16181d;--color-ink-soft:#232730;--color-muted:#646a75;--color-line:#e3e5e8;--color-panel:#f6f7f8;--color-accent:#b4532a;--color-accent-dark:#8f3f1e;--color-accent-light:#e0784a;--color-accent-soft:#fbeee7;--color-gold:#e8a93a;--color-header-end:#3a2218;--radius-md:.375rem;--radius-lg:.5rem;--radius-xl:.75rem}`;

/** Same defaults as the portal's page renderer (components/html-page.tsx), on body instead of :host. */
const BASE_CSS = `
html{background:#fff}
body{margin:0;padding:16px;color:var(--color-ink);font-family:Roboto,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;line-height:1.6}
*,*::before,*::after{box-sizing:border-box}
img,video,iframe{max-width:100%}
img,video{height:auto}
a{color:var(--color-accent)}
`;

/** Embeds the portal allows (lib/sanitize.ts); other iframes are removed there, so here too. */
const IFRAME_HOSTS = new Set(["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "www.google.com", "maps.google.com"]);

/**
 * Roughly what the portal's sanitizer does, so the preview matches what dealers will see:
 * no scripts, <style>/<link> tags, on… handlers, javascript: links or unknown iframes.
 * DOMParser builds an inert document: nothing in it runs or loads.
 */
function cleanForPreview(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("script,style,link,meta,base,object,embed,form,input,textarea,select,button,svg").forEach((n) => n.remove());
  doc.querySelectorAll("iframe").forEach((f) => {
    try {
      if (!IFRAME_HOSTS.has(new URL(f.getAttribute("src") ?? "").hostname)) f.remove();
    } catch {
      f.remove();
    }
  });
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  });
  return doc.body.innerHTML;
}

/** `theme`: the :root variables from themeCss (lib/theme.ts). */
export function buildPreview(html: string, css: string, theme: string) {
  // The CSS goes inside a <style> tag here, so it must not be able to close it.
  const safeCss = css.replace(/<\/style/gi, "<\\/style");
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${PORTAL_DEFAULTS}${theme}${BASE_CSS}</style><style>${safeCss}</style></head><body>${cleanForPreview(html)}</body></html>`;
}

/** No allow-scripts: nothing in the page can run. Links open in a new tab. */
export const PREVIEW_SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";
export const PREVIEW_WIDTHS = { desktop: { label: "Desktop", width: "100%" }, tablet: { label: "Tablet", width: "768px" }, phone: { label: "Phone", width: "390px" } } as const;
export type PreviewDevice = keyof typeof PREVIEW_WIDTHS;
