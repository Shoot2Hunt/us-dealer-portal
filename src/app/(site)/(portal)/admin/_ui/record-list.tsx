"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useConfirm } from "@/components/confirm-dialog";
import { showToast } from "@/components/toaster";
import { COLLECTIONS, type CollectionDef, type CollectionKey, type Values } from "@/lib/admin-data/defs";
import type { ListPage } from "@/lib/admin-data/list-view";
import { isScheduled, liveStatus, runStatus } from "@/lib/admin-data/list-view";
import { SITE_PATHS } from "@/lib/admin-data/content-defs";
import { BRAND_OPTIONS } from "@/lib/brands";
import { CONTACT_TOPICS } from "@/lib/contact";
import { usd } from "@/lib/money";
import { TRASH_DAYS, type TrashResult } from "@/lib/trash-shared";
import { api, dataUrl, json } from "./api";
import { thumb } from "./image-field";
import { Pager, rowActions, ViewLinks } from "./list-parts";
import { LocalDate } from "./local-date";

type Column = { title: string; cell: (v: Values) => React.ReactNode; className?: string };
const str = (v: unknown) => (typeof v === "string" ? v : "");
const Muted = ({ children }: { children: React.ReactNode }) => <span className="text-muted">{children}</span>;

const RUN = {
  running: ["Running", "bg-green-100 text-green-800"],
  scheduled: ["Scheduled", "bg-sky-100 text-sky-800"],
  ended: ["Ended", "bg-panel text-muted"],
  off: ["Off", "bg-panel text-muted"],
} as const;
const MESSAGE = { new: ["New", "bg-red-100 text-red-800"], in_progress: ["In progress", "bg-amber-100 text-amber-900"], resolved: ["Resolved", "bg-green-100 text-green-800"] } as const;
const Badge = ({ of: [text, cls] }: { of: readonly [string, string] }) => <span className={`badge whitespace-nowrap ${cls}`}>{text}</span>;

const PAGE = { published: ["Published", "bg-green-100 text-green-800"], changed: ["Published, with unpublished changes", "bg-amber-100 text-amber-900"], draft: ["Draft", "bg-panel text-muted"] } as const;
/** Changes made in Studio that aren't published yet. */
const DraftMark = ({ v }: { v: Values }) => (liveStatus(v) === "changed" ? <span className="ml-2 text-xs font-normal text-muted">Unpublished changes</span> : null);

function Dates({ from, to, none }: { from: unknown; to: unknown; none: string }) {
  const a = str(from), b = str(to);
  if (!a && !b) return <Muted>{none}</Muted>;
  if (a && b) return <><LocalDate iso={a} /> – <LocalDate iso={b} /></>;
  return a ? <>From <LocalDate iso={a} /></> : <>Until <LocalDate iso={b} /></>;
}

const hasScope = (v: Values) => ["brands", "categories", "skus"].some((k) => Array.isArray(v[k]) && (v[k] as unknown[]).length > 0);
const narrow = "max-md:hidden";

/** Each list's first column (the row's name) and the rest. */
const COLUMNS: Partial<Record<CollectionKey, { name: Column; rest: Column[] }>> = {
  promotions: {
    name: {
      title: "Title",
      cell: (v) => (
        <span className="flex items-center gap-3">
          <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-ink">
            {v.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${str(v.imageUrl)}?w=160&auto=format`} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="icon-[lucide--badge-percent] h-4 w-4 text-white/40" aria-hidden="true" />
            )}
          </span>
          {str(v.title) || "Untitled"}
        </span>
      ),
    },
    rest: [
      { title: "Discount", cell: (v) => (typeof v.percentOff === "number" ? `${v.percentOff}% off` : <Muted>Display only</Muted>), className: narrow },
      { title: "Covers", cell: (v) => (hasScope(v) ? "Certain products" : "Everything"), className: narrow },
      { title: "Dates", cell: (v) => <Dates from={v.startsAt} to={v.endsAt} none="No end date" />, className: narrow },
      { title: "Status", cell: (v) => <Badge of={RUN[runStatus(v)]} /> },
    ],
  },
  discountCodes: {
    name: { title: "Code", cell: (v) => <span className="font-mono">{str(v.code)}</span> },
    rest: [
      { title: "Discount", cell: (v) => (v.type === "amount" ? `${usd(Number(v.value ?? 0))} off the order` : `${Number(v.value ?? 0)}% off`) },
      {
        title: "Limits",
        cell: (v) => {
          const limits = [v.minSubtotal ? `${usd(Number(v.minSubtotal))} minimum` : "", v.maxUses ? `${Number(v.maxUses)} uses` : "", v.maxUsesPerDealer ? `${Number(v.maxUsesPerDealer)} per dealer` : "", hasScope(v) ? "certain products" : ""].filter(Boolean);
          return limits.length ? limits.join(", ") : <Muted>None</Muted>;
        },
        className: narrow,
      },
      { title: "Dates", cell: (v) => <Dates from={v.startsAt} to={v.endsAt} none="No end date" />, className: narrow },
      { title: "Status", cell: (v) => <Badge of={RUN[runStatus(v)]} /> },
    ],
  },
  productSettings: {
    name: { title: "Product", cell: (v) => str(v.label) || str(v.sku) || `Product #${String(v.productId ?? "")}` },
    rest: [
      { title: "SKU", cell: (v) => str(v.sku) || <Muted>None</Muted>, className: narrow },
      { title: "Dealer price", cell: (v) => (typeof v.dealerPrice === "number" ? usd(v.dealerPrice) : <Muted>Regular</Muted>) },
      { title: "Price dates", cell: (v) => (typeof v.dealerPrice === "number" ? <Dates from={v.saleStarts} to={v.saleEnds} none="Permanent" /> : <Muted>—</Muted>), className: narrow },
      { title: "Minimum", cell: (v) => (v.minQuantity ? Number(v.minQuantity) : <Muted>—</Muted>), className: narrow },
      {
        title: "Shown as",
        cell: (v) => (
          <span className="flex flex-wrap gap-1">
            {v.hidden === true ? <Badge of={["Hidden", "bg-panel text-muted"]} /> : <Badge of={["Visible", "bg-green-100 text-green-800"]} />}
            {v.featured === true && <Badge of={["Featured", "bg-sky-100 text-sky-800"]} />}
          </span>
        ),
      },
    ],
  },
  announcement: {
    name: { title: "Title", cell: (v) => <>{str(v.title) || "Untitled"}<DraftMark v={v} /></> },
    rest: [
      { title: "Text", cell: (v) => <span className="line-clamp-2 max-w-xl text-muted">{str(v.body)}</span>, className: narrow },
      { title: "Dates", cell: (v) => <Dates from={v.startsAt} to={v.endsAt} none="No end date" />, className: narrow },
      { title: "Status", cell: (v) => (v.published === false ? <Badge of={PAGE.draft} /> : <Badge of={RUN[runStatus(v)]} />) },
    ],
  },
  brand: {
    name: {
      title: "Brand",
      cell: (v) => (
        <span className="flex items-center gap-3">
          {v.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb(str(v.logo), 160)} alt="" className="h-10 w-16 shrink-0 rounded bg-white object-contain p-1" />
          ) : (
            <span className="h-10 w-2 shrink-0 rounded bg-line" style={{ background: str(v.color) || undefined }} aria-hidden="true" />
          )}
          <span>{str(v.name) || "Brand"}<DraftMark v={v} /></span>
        </span>
      ),
    },
    rest: [
      { title: "Store", cell: (v) => BRAND_OPTIONS.find((b) => b.value === v.storeKey)?.title ?? str(v.storeKey), className: narrow },
      { title: "Website", cell: (v) => str(v.website).replace(/^https?:\/\//, "") || <Muted>Store address</Muted>, className: narrow },
      { title: "In the portal", cell: (v) => <Badge of={v.published === false ? PAGE.draft : v.active === false ? ["Hidden", "bg-panel text-muted"] : ["Shown", "bg-green-100 text-green-800"]} /> },
    ],
  },
  page: {
    name: { title: "Title", cell: (v) => str(v.title) || "Untitled" },
    rest: [
      { title: "Address", cell: (v) => <span className="break-all">/p/{str(v.slug)}</span>, className: narrow },
      { title: "Linked in", cell: (v) => [v.showInNav === true ? "Header" : "", v.showInFooter === true ? "Footer" : ""].filter(Boolean).join(", ") || <Muted>—</Muted>, className: narrow },
      { title: "Last saved", cell: (v) => (v.updatedAt ? <LocalDate iso={str(v.updatedAt)} /> : null), className: narrow },
      { title: "Status", cell: (v) => <Badge of={PAGE[liveStatus(v)]} /> },
    ],
  },
  post: {
    name: {
      title: "Title",
      cell: (v) => (
        <span className="flex items-center gap-3">
          <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-ink">
            {v.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumb(str(v.cover), 160)} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="icon-[lucide--newspaper] h-4 w-4 text-white/40" aria-hidden="true" />
            )}
          </span>
          <span>{str(v.title) || "Untitled"}</span>
        </span>
      ),
    },
    rest: [
      { title: "Author", cell: (v) => str(v.author) || <Muted>—</Muted>, className: narrow },
      { title: "Date", cell: (v) => (v.publishedAt || v.published === true ? <LocalDate iso={str(v.publishedAt) || str(v.createdAt)} /> : <Muted>When published</Muted>), className: narrow },
      { title: "Status", cell: (v) => <Badge of={isScheduled(v) ? RUN.scheduled : PAGE[liveStatus(v)]} /> },
    ],
  },
  contactMessages: {
    name: { title: "From", cell: (v) => <>{typeof v.number === "number" && <span className="mr-1.5 font-normal text-muted">#{v.number}</span>}{str(v.name) || str(v.email) || "Unknown"}</> },
    rest: [
      {
        title: "Message",
        cell: (v) => (
          <span className="block max-w-xl">
            <span className="block font-medium">{CONTACT_TOPICS.find((t) => t.value === v.topic)?.title ?? str(v.topic)}</span>
            <span className="line-clamp-2 text-muted">{str(v.message)}</span>
          </span>
        ),
      },
      { title: "Received", cell: (v) => (v.submittedAt ? <><LocalDate iso={str(v.submittedAt)} time />{v.lastReplyAt ? <span className="block text-xs text-muted">They replied <LocalDate iso={str(v.lastReplyAt)} time /></span> : null}</> : null), className: narrow },
      { title: "Status", cell: (v) => <Badge of={MESSAGE[(v.status as keyof typeof MESSAGE) ?? "new"] ?? MESSAGE.new} /> },
    ],
  },
};

const nameOf = (v: Values) => str(v.title) || str(v.code) || str(v.label) || str(v.name) || str(v.email) || str(v.sku) || "this";
/** Turning this on would discount the whole catalog. */
const discountsEverything = (key: CollectionKey, v: Values) => key === "promotions" && typeof v.percentOff === "number" && v.percentOff > 0 && !hasScope(v) && runStatus({ ...v, active: true }) !== "ended";

/** One of the admin lists, WordPress style: status links, search, bulk actions, and actions under each row's name. */
export function RecordList({ collection, base, list, trash }: { collection: CollectionKey; base: string; list: ListPage<Values>; trash: number }) {
  const router = useRouter();
  const def: CollectionDef = COLLECTIONS[collection];
  const { name, rest } = COLUMNS[collection]!;
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [action, setAction] = useState("");
  const rows = list.rows;
  const idOf = (v: Values) => String(v.id);
  // Only rows still on screen count as picked.
  const chosen = rows.filter((r) => picked.has(idOf(r)));
  const allOn = rows.length > 0 && chosen.length === rows.length;
  const noun = def.singular.toLowerCase();
  const several = (n: number) => `${n} ${n === 1 ? noun : `${noun}s`}`;

  async function run(targets: Values[], what: string) {
    if (!targets.length || !what || busy) return;
    const one = targets.length === 1 ? `“${nameOf(targets[0]!)}”` : several(targets.length);
    if (what === "delete") {
      if (!(await confirm({ title: `Move ${one} to Trash?`, body: `${collection === "contactMessages" ? "" : "This takes effect for dealers right away. "}You can restore it from Trash for ${TRASH_DAYS} days.`, confirmLabel: "Move to Trash", tone: "danger", icon: "icon-[lucide--trash-2]" }))) return;
    } else if (what === "on") {
      const wide = targets.find((v) => v.active !== true && discountsEverything(collection, v));
      if (wide && !(await confirm({ title: `Take ${Number(wide.percentOff)}% off everything?`, body: `“${nameOf(wide)}” isn't limited to any products, so it discounts the whole catalog while it runs.`, confirmLabel: "Turn on" }))) return;
    }
    setBusy(true);
    const r = await api<{ results: TrashResult[] }>(`${dataUrl(collection)}/bulk`, json("POST", { ids: targets.map(idOf), action: what }));
    setBusy(false);
    const failed = r.ok ? r.data.results.flatMap((x) => (x.ok ? [] : [x.error])) : [];
    if (!r.ok) showToast(r.error, { ok: false });
    else if (failed.length) showToast(targets.length === 1 ? failed[0]! : `${failed.length} of ${targets.length} couldn't be changed: ${failed[0]}`, { ok: false });
    else showToast(what === "delete" ? `Moved ${one} to Trash.` : `Updated ${one}.`);
    if (r.ok) {
      setPicked(new Set());
      setAction("");
    }
    router.refresh();
  }

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const filters = { view: list.view, q: list.q };

  return (
    <div className="space-y-3">
      {confirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ViewLinks base={base} counts={list.counts} current={list.view} extra={{ title: "Trash", href: `/admin/trash?kind=${collection}`, n: trash }} label={`Filter ${def.title.toLowerCase()}`} />
        <form action={base} role="search" className="flex gap-2">
          {list.view && <input type="hidden" name="view" value={list.view} />}
          <input key={list.q} type="search" name="q" defaultValue={list.q} aria-label={`Search ${def.title.toLowerCase()}`} className="input w-52 py-1.5" />
          <button className="btn-ghost">Search</button>
        </form>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <select aria-label="Bulk actions" className="input w-auto py-1.5" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Bulk actions</option>
            {def.bulk?.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
            {def.canDelete && <option value="delete">Move to Trash</option>}
          </select>
          <button type="button" className="btn-ghost" disabled={busy || !action || !chosen.length} onClick={() => run(chosen, action)}>Apply</button>
          {chosen.length > 0 && <span className="self-center text-sm text-muted">{chosen.length} selected</span>}
        </div>
        <Pager base={base} filters={filters} page={list.page} pages={list.pages} total={list.total} />
      </div>

      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left">
            <tr>
              <th className="w-10 px-3 py-2.5"><input type="checkbox" aria-label="Select all on this page" checked={allOn} disabled={!rows.length} onChange={() => setPicked(allOn ? new Set() : new Set(rows.map(idOf)))} /></th>
              {[name, ...rest].map((c) => <th key={c.title} className={`px-3 py-2.5 font-medium ${c.className ?? ""}`}>{c.title}</th>)}
            </tr>
          </thead>
          <tbody>
            {!rows.length && (
              <tr><td colSpan={rest.length + 2} className="px-3 py-10 text-center text-muted">{list.q || list.view ? "Nothing matches." : collection === "contactMessages" ? "No messages yet." : `No ${def.title.toLowerCase()} yet.`}</td></tr>
            )}
            {rows.map((r) => {
              const id = idOf(r);
              const href = `${base}/${encodeURIComponent(id)}`;
              const unread = collection === "contactMessages" && (r.status ?? "new") === "new";
              // Only changes that would do something: "Turn off" on a promotion that's on.
              const quick = (def.bulk ?? []).filter((b) => Object.entries(b.values).some(([k, v]) => (r[k] ?? (k === "status" ? "new" : false)) !== v));
              return (
                <tr key={id} className={`group border-t border-line align-top first:border-t-0 hover:bg-panel/60 ${unread ? "shadow-[inset_4px_0_0_var(--color-accent)]" : ""}`}>
                  <td className="px-3 py-3"><input type="checkbox" aria-label={`Select ${nameOf(r)}`} checked={picked.has(id)} onChange={() => toggle(id)} /></td>
                  <td className="min-w-52 px-3 py-3">
                    <Link href={href} className="font-semibold text-accent hover:underline">{name.cell(r)}</Link>
                    {collection === "contactMessages" && <span className="block text-xs text-muted">{[str(r.company), str(r.email)].filter(Boolean).join(" · ")}</span>}
                    <div className={rowActions}>
                      <Link href={href} className="text-accent hover:underline">{collection === "contactMessages" ? "View" : "Edit"}</Link>
                      {def.drafts && ((collection === "post" ? liveStatus(r) === "published" && !isScheduled(r) : r.published === true) ? <a href={`${SITE_PATHS[collection]}${str(r.slug)}`} className="text-accent hover:underline">View</a> : <a href={`/preview/${collection}/${encodeURIComponent(id)}`} className="text-accent hover:underline">Preview</a>)}
                      {quick.map((b) => <span key={b.id}><button type="button" disabled={busy} className="text-accent hover:underline" onClick={() => run([r], b.id)}>{b.title}</button></span>)}
                      {def.canDuplicate && <Link href={`${base}/new?from=${encodeURIComponent(id)}`} className="text-accent hover:underline">Copy</Link>}
                      {def.canDelete && <span><button type="button" disabled={busy} className="text-red-700 hover:underline" onClick={() => run([r], "delete")}>Trash</button></span>}
                    </div>
                  </td>
                  {rest.map((c) => <td key={c.title} className={`px-3 py-3 ${c.className ?? ""}`}>{c.cell(r)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
