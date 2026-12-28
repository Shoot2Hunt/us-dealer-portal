import Link from "next/link";
import { change, STATS_RANGES, type Stats } from "@/lib/stats-shared";
import { Box, PageHead } from "../_ui/page-head";
import { DailyChart } from "./daily-chart";

const num = (n: number) => n.toLocaleString("en-US");
const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Visits and sales over the last 7, 30 or 90 days. */
export function AnalyticsView({ stats: s }: { stats: Stats }) {
  const tiles = [
    { label: "Sales", value: dollars(s.totals.revenue), delta: change(s.totals.revenue, s.previous.revenue) },
    { label: "Orders", value: num(s.totals.orders), delta: change(s.totals.orders, s.previous.orders) },
    { label: "Visitors", value: num(s.totals.visitors), delta: change(s.totals.visitors, s.previous.visitors) },
    { label: "Page views", value: num(s.totals.views), delta: change(s.totals.views, s.previous.views) },
    { label: "Accounts signed in", value: num(s.totals.signedInUsers) },
    { label: "Access requests", value: num(s.totals.accessRequests) },
  ];
  return (
    <div className="space-y-5">
      <PageHead title="Analytics" />
      <nav aria-label="Date range" className="inline-flex overflow-hidden rounded border border-line bg-surface text-sm">
        {STATS_RANGES.map((d) => (
          <Link key={d} href={`/admin/analytics?days=${d}`} scroll={false} aria-current={d === s.days ? "true" : undefined} className={`px-3 py-1.5 ${d === s.days ? "bg-accent font-medium text-white" : "hover:bg-panel"}`}>Last {d} days</Link>
        ))}
      </nav>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {tiles.map((t) => (
          <div key={t.label} className="rounded border border-line bg-surface p-4">
            <dt className="text-sm text-muted">{t.label}</dt>
            <dd className="mt-1 text-2xl font-semibold">{t.value}</dd>
            {t.delta && <dd className="mt-1 text-xs text-muted"><span className={t.delta.up === null ? "" : t.delta.up ? "text-green-700" : "text-red-700"}>{t.delta.text}</span> vs previous {s.days} days</dd>}
          </div>
        ))}
      </dl>
      <div className="grid gap-5 xl:grid-cols-2">
        <Box title="Sales per day"><DailyChart daily={s.daily} show="revenue" /></Box>
        <Box title="Visitors per day"><DailyChart daily={s.daily} show="visitors" /></Box>
        <Ranked title="Top pages" rows={s.topPages.map((p) => [p.path, p.views])} empty="No visits yet." />
        <Ranked title="Where visitors came from" rows={s.referrers.map((r) => [r.host, r.views])} empty="No visits from other sites yet." />
        <Ranked title="Who visited" rows={([["Signed out", s.audience.anonymous], ["Dealers", s.audience.dealers], ["Admins", s.audience.admins]] as [string, number][]).filter(([, n]) => n > 0)} empty="No visits yet." />
        <Ranked title="Devices" rows={s.devices.map((d) => [d.device.charAt(0).toUpperCase() + d.device.slice(1), d.views])} empty="No visits yet." />
        {s.countries.length > 0 && <Ranked title="Countries" rows={s.countries.map((c) => [countryName(c.country), c.views])} empty="" />}
      </div>
      <p className="max-w-3xl text-xs text-muted">Sales count orders that are paid or waiting on a payment. A visitor is one browser on one day, so the same person on two days counts twice. Days are in UTC.</p>
    </div>
  );
}

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Page views by one thing, most first, with a bar for each one's size. */
function Ranked({ title, rows, empty }: { title: string; rows: [string, number][]; empty: string }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <Box title={title}>
      {rows.length ? (
        <table className="w-full table-fixed text-sm">
          <colgroup><col /><col className="w-20" /></colgroup>
          <thead className="sr-only"><tr><th>{title}</th><th>Page views</th></tr></thead>
          <tbody>
            {rows.map(([label, n]) => (
              <tr key={label}>
                <td className="py-1.5 pr-4">
                  <span className="block truncate" title={label}>{label}</span>
                  <span className="mt-1 block h-1.5 rounded-r bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(n / max) * 100}%` }} aria-hidden="true" />
                </td>
                <td className="py-1.5 text-right align-top font-medium tabular-nums">{num(n)}</td>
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
