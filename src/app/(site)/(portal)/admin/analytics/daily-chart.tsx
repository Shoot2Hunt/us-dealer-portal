"use client";

import { useState } from "react";
import { axisTicks, type StatsDay } from "@/lib/stats-shared";

const HEIGHT = 180;
const num = (n: number) => n.toLocaleString("en-US");
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
/** $1.5K: room for the axis on phones. */
const shortMoney = (n: number) => `$${n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`;
const count = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? "" : "s"}`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const SHOW = {
  revenue: { label: "Sales per day", axis: shortMoney, lead: (d: StatsDay) => money(d.revenue), more: (d: StatsDay) => count(d.orders, "order"), heads: ["Sales", "Orders"], cells: (d: StatsDay) => [money(d.revenue), num(d.orders)], empty: "No sales in this period." },
  visitors: { label: "Visitors per day", axis: num, lead: (d: StatsDay) => count(d.visitors, "visitor"), more: (d: StatsDay) => count(d.views, "page view"), heads: ["Visitors", "Page views"], cells: (d: StatsDay) => [num(d.visitors), num(d.views)], empty: "No visits in this period." },
};

/** One bar per day. Hover, or focus and use the arrow keys, for a day's numbers. */
export function DailyChart({ daily, show }: { daily: StatsDay[]; show: keyof typeof SHOW }) {
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const { label, axis, lead, more, heads, cells, empty } = SHOW[show];
  const max = Math.max(...daily.map((d) => d[show]));
  if (!(max > 0)) return <p className="py-10 text-center text-sm text-muted">{empty}</p>;
  const ticks = axisTicks(max);
  const top = ticks.at(-1)!;
  const picked = at === null ? undefined : daily[at];
  const labelEvery = Math.ceil(daily.length / 6);

  return (
    <div>
      {table ? (
        <div className="max-h-56 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface"><tr>{["Day", ...heads].map((h, i) => <th key={h} className={`border-b border-line py-1.5 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
            <tbody>{[...daily].reverse().map((d) => <tr key={d.date}><td className="py-1">{day(d.date)}</td>{cells(d).map((c, i) => <td key={i} className="py-1 text-right tabular-nums">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-[3rem_minmax(0,1fr)] pt-12">
          <div className="relative text-xs text-muted tabular-nums" style={{ height: HEIGHT }} aria-hidden="true">
            {ticks.map((t) => <span key={t} className="absolute right-2 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>{axis(t)}</span>)}
          </div>
          <div
            className="relative outline-offset-4" style={{ height: HEIGHT }} tabIndex={0} role="group" aria-label={`${label}. Use the left and right arrow keys to read each day.`}
            onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && setAt(daily.length - 1)}
            onKeyDown={(e) => {
              const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
              if (!by) return;
              e.preventDefault();
              setAt((i) => Math.min(daily.length - 1, Math.max(0, (i ?? daily.length) + by)));
            }}
          >
            {ticks.map((t) => <div key={t} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />)}
            <div className="relative flex h-full" aria-hidden="true">
              {daily.map((d, i) => (
                // The whole column answers to the pointer, not just the bar.
                <div key={d.date} className={`flex h-full flex-1 items-end justify-center ${daily.length > 31 ? "px-[0.5px]" : "px-px"}`} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
                  <div className={`w-full max-w-6 rounded-t bg-[#257de0] dark:bg-[#338ced] ${at !== null && at !== i ? "opacity-50" : ""}`} style={{ height: d[show] > 0 ? `max(2px, ${(d[show] / top) * 100}%)` : 0 }} />
                </div>
              ))}
            </div>
            {picked && at !== null && (
              <div
                role="status" className="pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded border border-line bg-surface px-2.5 py-1 text-xs shadow-md"
                // Slides from left-aligned to right-aligned, so it never leaves the box.
                style={{ left: `${((at + 0.5) / daily.length) * 100}%`, transform: `translateX(-${((at + 0.5) / daily.length) * 100}%)` }}
              >
                <strong>{lead(picked)}</strong>
                <span className="block text-muted">{day(picked.date)} · {more(picked)}</span>
              </div>
            )}
          </div>
          <div className="relative col-start-2 mt-1.5 h-4 text-xs text-muted" aria-hidden="true">
            {daily.map((d, i) => i % labelEvery === 0 && <span key={d.date} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${((i + 0.5) / daily.length) * 100}%` }}>{day(d.date)}</span>)}
          </div>
        </div>
      )}
      <button type="button" className="mt-3 text-xs text-accent hover:underline" onClick={() => { setTable(!table); setAt(null); }}>{table ? "Show chart" : "Show as table"}</button>
    </div>
  );
}
