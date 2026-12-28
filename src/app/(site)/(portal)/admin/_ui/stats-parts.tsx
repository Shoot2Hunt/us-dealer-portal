import Link from "next/link";
import { change, type Stats } from "@/lib/stats-shared";
import { Box } from "./page-head";

/** Pieces shared by Admin → Analytics and the dashboard. */

export const num = (n: number) => n.toLocaleString("en-US");
export const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

type Tile = { label: string; value: string; delta?: ReturnType<typeof change> };

/** The headline numbers, each with its change from the period before. */
export const mainTiles = (s: Stats): Tile[] => [
  { label: "Sales", value: dollars(s.totals.revenue), delta: change(s.totals.revenue, s.previous.revenue) },
  { label: "Orders", value: num(s.totals.orders), delta: change(s.totals.orders, s.previous.orders) },
  { label: "Visitors", value: num(s.totals.visitors), delta: change(s.totals.visitors, s.previous.visitors) },
  { label: "Page views", value: num(s.totals.views), delta: change(s.totals.views, s.previous.views) },
];

export function StatTiles({ tiles, days, className }: { tiles: Tile[]; days: number; className: string }) {
  return (
    <dl className={`grid gap-3 ${className}`}>
      {tiles.map((t) => (
        <div key={t.label} className="rounded border border-line bg-surface p-4">
          <dt className="text-sm text-muted">{t.label}</dt>
          <dd className="mt-1 text-2xl font-semibold">{t.value}</dd>
          {t.delta && <dd className="mt-1 text-xs text-muted"><span className={t.delta.up === null ? "" : t.delta.up ? "text-green-700" : "text-red-700"}>{t.delta.text}</span> vs previous {days} days</dd>}
        </div>
      ))}
    </dl>
  );
}

export type RankedRow = { key?: string; label: string; n: number; href?: string; note?: string };

/** Things ranked by a number, most first, with a bar for each one's size. */
export function Ranked({ title, rows, empty, unit = "Page views", format = num, more }: { title: string; rows: RankedRow[]; empty: string; unit?: string; format?: (n: number) => string; more?: { href: string; label: string } }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <Box title={title} more={more}>
      {rows.length ? (
        <table className="w-full table-fixed text-sm">
          <colgroup><col /><col className="w-24" /></colgroup>
          <thead className="sr-only"><tr><th>{title}</th><th>{unit}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key ?? r.label}>
                <td className="py-1.5 pr-4">
                  <span className="block truncate" title={r.label}>{r.href ? <Link href={r.href} className="text-accent hover:underline">{r.label}</Link> : r.label}</span>
                  <span className="mt-1 block h-1.5 rounded-r bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(Math.max(0, r.n) / max) * 100}%` }} aria-hidden="true" />
                </td>
                <td className="py-1.5 text-right align-top font-medium tabular-nums">
                  {format(r.n)}
                  {r.note && <span className="block text-xs font-normal text-muted">{r.note}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </Box>
  );
}
