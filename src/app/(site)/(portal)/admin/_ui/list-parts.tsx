import Link from "next/link";
import { listHref } from "@/lib/admin-data/list-view";

type Filters = Record<string, string | undefined>;

/** "All (12) | Running (3) | Off (9)" above a list. */
export function ViewLinks({ base, param = "view", counts, current, extra, label }: { base: string; param?: string; counts: { id: string; title: string; n: number }[]; current: string; extra?: { title: string; href: string; n: number }; label: string }) {
  const links = [...counts.filter((c) => !c.id || c.n > 0 || c.id === current).map((c) => ({ title: c.title, n: c.n, href: listHref(base, { [param]: c.id }), on: c.id === current })), ...(extra && extra.n > 0 ? [{ ...extra, on: false }] : [])];
  return (
    <nav aria-label={label} className="text-sm">
      <ul className="flex flex-wrap gap-y-1">
        {links.map((l, i) => (
          <li key={l.href} className={i ? "ml-2 border-l border-line pl-2" : ""}>
            <Link href={l.href} aria-current={l.on ? "true" : undefined} className={l.on ? "font-semibold" : "text-accent hover:underline"}>{l.title}</Link> <span className="text-muted">({l.n.toLocaleString()})</span>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Item count and page arrows, at the right of a list's toolbar. */
export function Pager({ base, filters, page, pages, total }: { base: string; filters: Filters; page: number; pages: number; total: number }) {
  const arrow = (to: number, icon: string, label: string) =>
    to < 1 || to > pages ? (
      <span className="btn-ghost px-2 opacity-40" aria-hidden="true"><span className={`${icon} h-4 w-4`} /></span>
    ) : (
      <Link href={listHref(base, { ...filters, page: to })} className="btn-ghost px-2" aria-label={label}><span className={`${icon} h-4 w-4`} aria-hidden="true" /></Link>
    );
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <span>{total.toLocaleString()} item{total === 1 ? "" : "s"}</span>
      {pages > 1 && (
        <>
          {arrow(page - 1, "icon-[lucide--chevron-left]", "Previous page")}
          <span>{page} of {pages}</span>
          {arrow(page + 1, "icon-[lucide--chevron-right]", "Next page")}
        </>
      )}
    </div>
  );
}

/** The buttons under a row's name: always there on touch screens and small ones, on hover or focus otherwise. */
export const rowActions =
  "mt-1 flex flex-wrap items-center text-xs opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-lg:opacity-100 pointer-coarse:opacity-100 [&>*+*]:ml-2 [&>*+*]:border-l [&>*+*]:border-line [&>*+*]:pl-2";
