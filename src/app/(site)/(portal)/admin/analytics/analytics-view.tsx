import Link from "next/link";
import { STATS_RANGES, type Stats } from "@/lib/stats-shared";
import { Box, PageHead } from "../_ui/page-head";
import { mainTiles, num, Ranked, StatTiles } from "../_ui/stats-parts";
import { DailyChart } from "./daily-chart";

/** Visits and sales over the last 7, 30 or 90 days. */
export function AnalyticsView({ stats: s }: { stats: Stats }) {
  const tiles = [
    ...mainTiles(s),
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
      <StatTiles tiles={tiles} days={s.days} className="grid-cols-2 md:grid-cols-3 2xl:grid-cols-6" />
      <div className="grid gap-5 xl:grid-cols-2">
        <Box title="Sales per day"><DailyChart daily={s.daily} show="revenue" /></Box>
        <Box title="Visitors per day"><DailyChart daily={s.daily} show="visitors" /></Box>
        <Ranked title="Top pages" rows={s.topPages.map((p) => ({ label: p.path, n: p.views }))} empty="No visits yet." />
        <Ranked title="Where visitors came from" rows={s.referrers.map((r) => ({ label: r.host, n: r.views }))} empty="No visits from other sites yet." />
        <Ranked title="Who visited" rows={[{ label: "Signed out", n: s.audience.anonymous }, { label: "Dealers", n: s.audience.dealers }, { label: "Admins", n: s.audience.admins }].filter((r) => r.n > 0)} empty="No visits yet." />
        <Ranked title="Devices" rows={s.devices.map((d) => ({ label: d.device.charAt(0).toUpperCase() + d.device.slice(1), n: d.views }))} empty="No visits yet." />
        {s.countries.length > 0 && <Ranked title="Countries" rows={s.countries.map((c) => ({ label: countryName(c.country), n: c.views }))} empty="" />}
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
