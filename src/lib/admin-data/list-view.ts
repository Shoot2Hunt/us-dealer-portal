import { promotionStatus } from "../promotion-edit";
import type { CollectionDef, CollectionKey, Values } from "./defs";

/**
 * The portal's admin lists (/admin/discount-codes and so on): the status links above each
 * table, search and paging. Pure functions, run on the server so only one page of rows is sent.
 */

export type ListViewDef = { id: string; title: string; match: (v: Values) => boolean };

/** On/off and dates, for anything with `active`, `startsAt` and `endsAt`. */
export const runStatus = (v: Values) =>
  promotionStatus({ active: v.active === true, startsAt: typeof v.startsAt === "string" ? v.startsAt : null, endsAt: typeof v.endsAt === "string" ? v.endsAt : null });

const RUN_VIEWS: ListViewDef[] = [
  { id: "running", title: "Running", match: (v) => runStatus(v) === "running" },
  { id: "scheduled", title: "Scheduled", match: (v) => runStatus(v) === "scheduled" },
  { id: "ended", title: "Ended", match: (v) => runStatus(v) === "ended" },
  { id: "off", title: "Off", match: (v) => runStatus(v) === "off" },
];

/** Whether dealers see it, for content that can have a draft. */
export const liveStatus = (v: Values): "published" | "changed" | "draft" => (v.published !== true ? "draft" : v.draft === true ? "changed" : "published");

/** A published blog post dated later: dealers see it from then on. */
export const isScheduled = (v: Values) => liveStatus(v) === "published" && typeof v.publishedAt === "string" && Date.parse(v.publishedAt) > Date.now();

export const LIST_VIEWS: Partial<Record<CollectionKey, ListViewDef[]>> = {
  promotions: RUN_VIEWS,
  discountCodes: RUN_VIEWS,
  productSettings: [
    { id: "priced", title: "With a dealer price", match: (v) => typeof v.dealerPrice === "number" },
    { id: "featured", title: "Featured", match: (v) => v.featured === true },
    { id: "hidden", title: "Hidden", match: (v) => v.hidden === true },
  ],
  announcement: RUN_VIEWS,
  page: [
    { id: "published", title: "Published", match: (v) => liveStatus(v) !== "draft" },
    { id: "drafts", title: "Drafts", match: (v) => liveStatus(v) !== "published" },
  ],
  post: [
    { id: "published", title: "Published", match: (v) => liveStatus(v) !== "draft" && !isScheduled(v) },
    { id: "scheduled", title: "Scheduled", match: isScheduled },
    { id: "drafts", title: "Drafts", match: (v) => liveStatus(v) !== "published" },
  ],
  contactMessages: [
    { id: "new", title: "New", match: (v) => (v.status ?? "new") === "new" },
    { id: "in_progress", title: "In progress", match: (v) => v.status === "in_progress" },
    { id: "resolved", title: "Resolved", match: (v) => v.status === "resolved" },
  ],
};

export type ListQuery = { view: string; q: string; page: number };
export type ListPage<T> = { rows: T[]; view: string; q: string; page: number; pages: number; total: number; counts: { id: string; title: string; n: number }[] };

/** ?view=&q=&page= as sent by the browser. */
export function parseListQuery(sp: Record<string, string | string[] | undefined>): ListQuery {
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return { view: str(sp.view), q: str(sp.q).trim().slice(0, 200), page: Math.max(1, Math.floor(Number(str(sp.page))) || 1) };
}

/** Cut a list into pages, keeping the page number within range. */
export function paginate<T>(rows: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(page, pages);
  return { rows: rows.slice((at - 1) * size, at * size), page: at, pages, total: rows.length };
}

export function listPage(def: CollectionDef, records: Values[], query: ListQuery, size = 20): ListPage<Values> {
  const views = LIST_VIEWS[def.key as CollectionKey] ?? [];
  const view = views.find((v) => v.id === query.view);
  // "#1001" finds message 1001.
  const terms = query.q.toLowerCase().split(/\s+/).filter(Boolean).map((t) => t.replace(/^#(?=\d+$)/, ""));
  const found = records.filter((r) => {
    if (view && !view.match(r)) return false;
    const hay = (def.search ?? []).map((k) => String(r[k] ?? "")).join(" ").toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
  return {
    ...paginate(found, query.page, size),
    view: view?.id ?? "",
    q: query.q,
    counts: [{ id: "", title: "All", n: records.length }, ...views.map((v) => ({ id: v.id, title: v.title, n: records.filter(v.match).length }))],
  };
}

/** A list's address with these filters. */
export function listHref(base: string, q: Record<string, string | number | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v && !(k === "page" && v === 1)) u.set(k, String(v));
  return u.size ? `${base}?${u}` : base;
}
