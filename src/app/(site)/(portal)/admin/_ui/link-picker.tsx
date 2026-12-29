"use client";

import { useState } from "react";
import { categoryHref, categoryOf, hrefToLink, LINK_PAGES, linkToHref } from "@/lib/admin-data/content-defs";
import type { Values } from "@/lib/admin-data/defs";
import { categoryLabel } from "../../inventory/filters";
import { useFormContext } from "./form-context";

type Props = { id: string; value: unknown; onChange: (v: unknown) => void; aria: object };

/** Where a menu item or button goes: a portal page, one of the admin's own pages, a product category, or any address. */
export function LinkPicker({ id, value, onChange, aria }: Props) {
  const { pages, categories } = useFormContext();
  // Picked "Custom link": stay on it, even while what's typed is also the address of something in the list.
  const [custom, setCustom] = useState(false);
  const l = (value && typeof value === "object" ? value : {}) as Values;
  const ref = (l.page as { _ref?: string } | undefined)?._ref;
  const category = l.kind === "url" ? categoryOf(l.url) : null;
  const at = custom && l.kind === "url" ? "url" : category ? `cat:${category}` : l.kind === "url" ? "url" : l.kind === "page" && ref ? `page:${ref}` : typeof l.path === "string" ? l.path : "";
  const pick = (v: string) => {
    setCustom(v === "url");
    if (!v) onChange(null);
    else if (v === "url") onChange({ kind: "url", url: "" });
    else if (v.startsWith("cat:")) onChange({ kind: "url", url: categoryHref(v.slice(4)) });
    else if (v.startsWith("page:")) onChange({ kind: "page", page: { _type: "reference", _ref: v.slice(5) } });
    else onChange({ kind: "portal", path: v });
  };
  // One that has no products any more still shows as what it is.
  const cats = category && !categories.includes(category) ? [category, ...categories] : categories;
  return (
    <div className="space-y-2">
      <select id={id} className="input" value={at} onChange={(e) => pick(e.target.value)} {...aria}>
        <option value="">—</option>
        <optgroup label="Custom"><option value="url">Custom link (web address, email or phone)</option></optgroup>
        <optgroup label="Portal">{LINK_PAGES.map((p) => <option key={p.value} value={p.value}>{p.title}</option>)}</optgroup>
        {(pages.length > 0 || (l.kind === "page" && ref)) && (
          <optgroup label="Your pages">
            {pages.map((p) => <option key={p.id} value={`page:${p.id}`}>{p.title}</option>)}
            {l.kind === "page" && ref && !pages.some((p) => p.id === ref) && <option value={at}>A page that isn&apos;t published</option>}
          </optgroup>
        )}
        {cats.length > 0 && <optgroup label="Product categories">{cats.map((c) => <option key={c} value={`cat:${c}`}>{categoryLabel(c)}</option>)}</optgroup>}
      </select>
      {at === "url" && <input className="input" aria-label="Address" placeholder="https://…, mailto:…, tel:… or /inventory?sale=1" maxLength={2000} value={typeof l.url === "string" ? l.url : ""} onChange={(e) => onChange({ kind: "url", url: e.target.value })} />}
    </div>
  );
}

/** The same picker for links kept as a plain address (the footer's). */
export function HrefPicker({ value, onChange, ...rest }: Props) {
  const { pages } = useFormContext();
  // What was picked, so typing /orders as a custom link doesn't turn into the Orders page halfway.
  const [picked, setPicked] = useState<Values | null>(null);
  const link = picked && linkToHref(picked, pages) === (value ?? "") ? picked : hrefToLink(value, pages);
  const change = (v: unknown) => {
    setPicked(v as Values | null);
    onChange(linkToHref(v as Values | null, pages));
  };
  return <LinkPicker {...rest} value={link} onChange={change} />;
}

/** The same in a few words, for a folded-up row. */
export function useLinkName() {
  const { pages } = useFormContext();
  return (value: unknown): string => {
    const l = (value && typeof value === "object" ? value : {}) as Values;
    const category = l.kind === "url" ? categoryOf(l.url) : null;
    if (category) return `Category: ${categoryLabel(category)}`;
    if (l.kind === "url") return String(l.url ?? "");
    if (l.kind === "page") return pages.find((p) => p.id === (l.page as { _ref?: string } | undefined)?._ref)?.title ?? "";
    return LINK_PAGES.find((p) => p.value === l.path)?.title ?? "";
  };
}
