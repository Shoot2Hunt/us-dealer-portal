"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Button, Card, Flex, Stack, Text } from "@sanity/ui";
import { useClient, type ObjectInputProps } from "sanity";
import { themeCss, type ThemeSettings } from "../../lib/theme";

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

function buildDocument(html: string, css: string, theme: string) {
  // The CSS goes inside a <style> tag here, so it must not be able to close it.
  const safeCss = css.replace(/<\/style/gi, "<\\/style");
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${PORTAL_DEFAULTS}${theme}${BASE_CSS}</style><style>${safeCss}</style></head><body>${cleanForPreview(html)}</body></html>`;
}

const WIDTHS = { desktop: { label: "Desktop", width: "100%" }, tablet: { label: "Tablet", width: "768px" }, phone: { label: "Phone", width: "390px" } } as const;
type Device = keyof typeof WIDTHS;

/**
 * Live preview of a Studio page written with HTML & CSS, updated as you type. Rendered in a
 * sandboxed frame: scripts can't run, and its CSS can't touch Studio.
 */
function PagePreview({ html, css, slug }: { html: string; css: string; slug: string }) {
  const client = useClient({ apiVersion: "2026-11-01" });

  const [theme, setTheme] = useState("");
  const [srcDoc, setSrcDoc] = useState("");
  const [device, setDevice] = useState<Device>("desktop");
  const [height, setHeight] = useState(240);
  const frame = useRef<HTMLIFrameElement>(null);
  const observer = useRef<ResizeObserver | null>(null);

  // The portal's current theme colors and corners, so the preview matches.
  useEffect(() => {
    let live = true;
    client
      .fetch<ThemeSettings | null>(`*[_id == "themeSettings"][0]{preset, customAccent, customInk, customGold, corners}`)
      .then((t) => live && setTheme(themeCss(t)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [client]);

  // Rebuilt shortly after typing stops, so the frame doesn't reload on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSrcDoc(buildDocument(html, css, theme)), 250);
    return () => clearTimeout(t);
  }, [html, css, theme]);

  useEffect(() => () => observer.current?.disconnect(), []);

  // The frame grows with its content (sandboxed without scripts, but same-origin so it can be measured).
  const onLoad = () => {
    observer.current?.disconnect();
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    const measure = () => setHeight(Math.min(4000, Math.max(160, doc.documentElement.scrollHeight)));
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(doc.body);
  };

  const empty = !html.trim();

  return (
    <Stack gap={3}>
      <Flex align="center" justify="space-between" gap={2} wrap="wrap">
        <Text size={1} weight="semibold">
          Live preview
        </Text>
        <Flex gap={1}>
          {(Object.keys(WIDTHS) as Device[]).map((d) => (
            <Button key={d} text={WIDTHS[d].label} mode={device === d ? "default" : "ghost"} tone={device === d ? "primary" : "default"} fontSize={1} padding={2} onClick={() => setDevice(d)} />
          ))}
        </Flex>
      </Flex>
      <Card border radius={2} tone="transparent" padding={empty ? 4 : 2} style={{ overflowX: "auto" }}>
        {empty ? (
          <Text size={1} muted align="center">
            Type some HTML on the left to see it here.
          </Text>
        ) : (
          <Box style={{ width: WIDTHS[device].width, maxWidth: "100%", margin: "0 auto", transition: "width 200ms ease" }}>
            <iframe
              ref={frame}
              title="Page preview"
              srcDoc={srcDoc}
              onLoad={onLoad}
              // No allow-scripts: nothing in the page can run. Links open in a new tab.
              sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              style={{ display: "block", width: "100%", height, border: 0, borderRadius: 4, background: "#fff" }}
            />
          </Box>
        )}
      </Card>
      <Text size={1} muted>
        Shows your unsaved changes, in the portal&apos;s theme colors. Fonts may differ slightly from the portal.
        {slug && (
          <>
            {" "}
            <a href={`/p/${slug}`} target="_blank" rel="noreferrer">
              Open the published page
            </a>
          </>
        )}
      </Text>
    </Stack>
  );
}

type PageDoc = { format?: string; html?: string; css?: string; slug?: { current?: string } };

/** Below this editor width the preview goes under the fields instead of beside them. */
const TWO_COLUMN_MIN = 900;

/**
 * The whole Page form. For pages written with HTML & CSS it becomes two columns: the fields on
 * the left and a live preview on the right, which stays in view while you scroll the fields.
 * Studio normally caps the form at ~640px; that cap is lifted while this layout is shown.
 */
export function PageFormInput(props: ObjectInputProps) {
  const doc = (props.value ?? {}) as PageDoc;
  const html = doc.format === "html";
  const wrapper = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const el = wrapper.current;
    if (!html || !el) return;

    // Lift Studio's form width cap: the nearest ancestor with a max-width. Restored on the way out.
    let capped: HTMLElement | null = null;
    let previous = "";
    for (let node = el.parentElement, depth = 0; node && depth < 10; node = node.parentElement, depth++) {
      if (getComputedStyle(node).maxWidth !== "none") {
        capped = node;
        previous = node.style.maxWidth;
        node.style.maxWidth = "none";
        break;
      }
    }

    const observer = new ResizeObserver(([entry]) => setWide((entry?.contentRect.width ?? 0) >= TWO_COLUMN_MIN));
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (capped) capped.style.maxWidth = previous;
    };
  }, [html]);

  if (!html) return props.renderDefault(props);

  return (
    <div
      ref={wrapper}
      style={{ display: "grid", gridTemplateColumns: wide ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 32, alignItems: "start" }}
    >
      <div style={{ minWidth: 0 }}>{props.renderDefault(props)}</div>
      <div style={wide ? { position: "sticky", top: 16, maxHeight: "calc(100vh - 140px)", overflowY: "auto" } : undefined}>
        <PagePreview html={doc.html ?? ""} css={doc.css ?? ""} slug={doc.slug?.current ?? ""} />
      </div>
    </div>
  );
}
