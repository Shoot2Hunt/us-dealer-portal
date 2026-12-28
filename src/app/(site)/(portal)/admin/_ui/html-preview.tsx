"use client";

import { useEffect, useRef, useState } from "react";
import { buildPreview, PREVIEW_SANDBOX, PREVIEW_WIDTHS, type PreviewDevice } from "@/lib/page-preview";
import { themeCss, type ThemeSettings } from "@/lib/theme";
import { api, dataUrl } from "./api";

/** An HTML & CSS page as you type it, in the portal's theme. Sandboxed: scripts can't run. */
export function HtmlPreview({ html, css }: { html: string; css: string }) {
  const [theme, setTheme] = useState("");
  const [srcDoc, setSrcDoc] = useState("");
  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [height, setHeight] = useState(240);
  const frame = useRef<HTMLIFrameElement>(null);
  const observer = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    void api<{ record: ThemeSettings }>(dataUrl("themeSettings"), {}).then((r) => r.ok && setTheme(themeCss(r.data.record)));
    return () => observer.current?.disconnect();
  }, []);
  // Shortly after typing stops, so the frame doesn't reload on every key.
  useEffect(() => {
    const t = setTimeout(() => setSrcDoc(buildPreview(html, css, theme)), 250);
    return () => clearTimeout(t);
  }, [html, css, theme]);

  // As tall as what's in it.
  const onLoad = () => {
    observer.current?.disconnect();
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    const measure = () => setHeight(Math.min(4000, Math.max(160, doc.body.offsetHeight)));
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(doc.body);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Live preview</h3>
        <div role="group" aria-label="Preview width" className="flex overflow-hidden rounded border border-line text-xs">
          {(Object.keys(PREVIEW_WIDTHS) as PreviewDevice[]).map((d) => (
            <button key={d} type="button" aria-pressed={device === d} className={`px-2.5 py-1 ${device === d ? "bg-ink text-white" : "hover:bg-panel"}`} onClick={() => setDevice(d)}>{PREVIEW_WIDTHS[d].label}</button>
          ))}
        </div>
      </div>
      <div className="max-h-[80dvh] overflow-auto rounded border border-line bg-panel p-2">
        {html.trim() ? (
          <div className="mx-auto" style={{ width: PREVIEW_WIDTHS[device].width }}>
            <iframe ref={frame} title="Page preview" srcDoc={srcDoc} onLoad={onLoad} sandbox={PREVIEW_SANDBOX} className="block w-full rounded border-0 bg-white" style={{ height }} />
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-muted">Type some HTML to see it here.</p>
        )}
      </div>
    </div>
  );
}
