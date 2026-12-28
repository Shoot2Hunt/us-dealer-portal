"use client";

import { LINK_PAGES } from "@/lib/admin-data/content-defs";
import type { Values } from "@/lib/admin-data/defs";
import { useFormContext } from "./form-context";

/** Where a menu item or button goes: a portal page, one of the admin's own pages, or any address. */
export function LinkPicker({ id, value, onChange, aria }: { id: string; value: unknown; onChange: (v: unknown) => void; aria: object }) {
  const { pages } = useFormContext();
  const l = (value && typeof value === "object" ? value : {}) as Values;
  const ref = (l.page as { _ref?: string } | undefined)?._ref;
  const at = l.kind === "url" ? "url" : l.kind === "page" && ref ? `page:${ref}` : typeof l.path === "string" ? l.path : "";
  const pick = (v: string) => {
    if (!v) onChange(null);
    else if (v === "url") onChange({ kind: "url", url: "" });
    else if (v.startsWith("page:")) onChange({ kind: "page", page: { _type: "reference", _ref: v.slice(5) } });
    else onChange({ kind: "portal", path: v });
  };
  return (
    <div className="space-y-2">
      <select id={id} className="input" value={at} onChange={(e) => pick(e.target.value)} {...aria}>
        <option value="">—</option>
        <optgroup label="Portal">{LINK_PAGES.map((p) => <option key={p.value} value={p.value}>{p.title}</option>)}</optgroup>
        {(pages.length > 0 || (l.kind === "page" && ref)) && (
          <optgroup label="Your pages">
            {pages.map((p) => <option key={p.id} value={`page:${p.id}`}>{p.title}</option>)}
            {l.kind === "page" && ref && !pages.some((p) => p.id === ref) && <option value={at}>A page that isn&apos;t published</option>}
          </optgroup>
        )}
        <optgroup label="Somewhere else"><option value="url">Web address, email or phone…</option></optgroup>
      </select>
      {l.kind === "url" && <input className="input" aria-label="Address" placeholder="https://…, mailto:… or tel:…" maxLength={2000} value={typeof l.url === "string" ? l.url : ""} onChange={(e) => onChange({ ...l, url: e.target.value })} />}
    </div>
  );
}

/** The same in a few words, for a folded-up row. */
export function useLinkName() {
  const { pages } = useFormContext();
  return (value: unknown): string => {
    const l = (value && typeof value === "object" ? value : {}) as Values;
    if (l.kind === "url") return String(l.url ?? "");
    if (l.kind === "page") return pages.find((p) => p.id === (l.page as { _ref?: string } | undefined)?._ref)?.title ?? "";
    return LINK_PAGES.find((p) => p.value === l.path)?.title ?? "";
  };
}
