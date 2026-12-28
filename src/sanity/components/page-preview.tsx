"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Button, Card, Flex, Stack, Text } from "@sanity/ui";
import { useClient, type ObjectInputProps } from "sanity";
import { buildPreview, PREVIEW_SANDBOX, PREVIEW_WIDTHS as WIDTHS, type PreviewDevice as Device } from "../../lib/page-preview";
import { themeCss, type ThemeSettings } from "../../lib/theme";


/**
 * Live preview of a Studio page written with HTML & CSS, updated as you type. Rendered in a
 * sandboxed frame: scripts can't run, and its CSS can't touch Studio.
 */
function PagePreview({ html, css, path }: { html: string; css: string; path: string }) {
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
    const t = setTimeout(() => setSrcDoc(buildPreview(html, css, theme)), 250);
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
              sandbox={PREVIEW_SANDBOX}
              style={{ display: "block", width: "100%", height, border: 0, borderRadius: 4, background: "#fff" }}
            />
          </Box>
        )}
      </Card>
      <Text size={1} muted>
        Shows your unsaved changes, in the portal&apos;s theme colors. Fonts may differ slightly from the portal.
        {path && (
          <>
            {" "}
            <a href={path} target="_blank" rel="noreferrer">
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
 * The whole Page (or Blog post) form. For ones written with HTML & CSS it becomes two columns: the fields on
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
        <PagePreview html={doc.html ?? ""} css={doc.css ?? ""} path={doc.slug?.current ? `${props.schemaType.name === "post" ? "/blog/" : "/p/"}${doc.slug.current}` : ""} />
      </div>
    </div>
  );
}
