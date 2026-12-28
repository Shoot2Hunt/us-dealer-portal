import Link from "next/link";
import { OrderStatus } from "@/components/status";
import type { User } from "@/lib/db";
import { getDashboardActivity } from "@/lib/dashboard-activity";
import { reportError } from "@/lib/errors";
import { usd } from "@/lib/money";
import { getStats } from "@/lib/stats";
import { Box } from "./_ui/page-head";
import { dollars, mainTiles, num, Ranked, StatTiles } from "./_ui/stats-parts";
import { DailyChart } from "./analytics/daily-chart";

const DAYS = 30;
const shortDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Denver" });
const Unavailable = () => <p className="text-sm text-muted">Couldn&apos;t load this right now. Refresh the page to try again.</p>;

export function SectionLoading({ label }: { label: string }) {
  return (
    <div role="status" className="flex h-40 items-center justify-center gap-2 rounded border border-line bg-surface text-sm text-muted">
      <span className="icon-[lucide--loader-circle] h-4 w-4 animate-spin" aria-hidden="true" /> {label}
    </div>
  );
}

/** Sales and traffic over the last 30 days: the short version of Admin → Analytics. */
export async function StatsSection({ admin }: { admin: User }) {
  const stats = await getStats(admin, DAYS).catch((err) => {
    reportError("dashboard: stats", err);
    return null;
  });
  if (!stats) return <Box title="Analytics"><Unavailable /></Box>;
  return (
    <section className="space-y-3" aria-labelledby="dashboard-stats">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="dashboard-stats" className="text-lg font-semibold">Last {DAYS} days</h2>
        <Link href={`/admin/analytics?days=${DAYS}`} className="text-sm text-accent hover:underline">All analytics</Link>
      </div>
      <StatTiles tiles={mainTiles(stats)} days={DAYS} className="grid-cols-2 xl:grid-cols-4" />
      <div className="grid gap-5 pt-2 xl:grid-cols-2">
        <Box title="Sales per day"><DailyChart daily={stats.daily} show="revenue" /></Box>
        <Box title="Visitors per day"><DailyChart daily={stats.daily} show="visitors" /></Box>
      </div>
    </section>
  );
}

/** Latest orders and messages, and who and what is selling. */
export async function ActivitySection({ admin }: { admin: User }) {
  const { orders, products, dealers, messages } = await getDashboardActivity(admin, DAYS);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Box title="Recent orders" more={{ href: "/admin/orders", label: "All orders" }} className={messages === undefined ? "xl:col-span-2" : ""}>
        {!orders ? <Unavailable /> : orders.length ? (
          <div className="-my-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="sr-only"><tr><th>Order</th><th>Dealer</th><th>Status</th><th>Total</th></tr></thead>
              <tbody className="divide-y divide-line">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="whitespace-nowrap py-2 pr-3">
                      <Link href={`/admin/orders/${o.id}`} className="font-medium text-accent hover:underline">#{o.number}</Link>
                      <span className="block text-xs text-muted">{shortDate(o.createdAt)}</span>
                    </td>
                    <td className="py-2 pr-3">{o.dealer}</td>
                    <td className="py-2 pr-3"><OrderStatus status={o.status} woo={o.woo} /></td>
                    <td className="py-2 text-right tabular-nums">{usd(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted">No orders yet.</p>}
      </Box>
      {messages !== undefined && (
        <Box title="Recent messages" more={{ href: "/admin/messages", label: "All messages" }}>
          {!messages ? <Unavailable /> : messages.length ? (
            <ul className="-my-2 divide-y divide-line text-sm">
              {messages.map((m) => (
                <li key={m.id} className="py-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={`/admin/messages/${m.id}`} className="min-w-0 truncate font-medium text-accent hover:underline">{m.name}{m.company && ` · ${m.company}`}</Link>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                      {m.status === "new" && <span className="badge bg-sky-50 text-sky-800">New</span>}
                      {shortDate(m.submittedAt)}
                    </span>
                  </div>
                  <p className="truncate text-muted">{m.message}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No messages yet.</p>}
        </Box>
      )}
      {products ? (
        <Ranked title={`Best sellers, last ${DAYS} days`} unit="Sales" format={dollars} empty="No sales in this period."
          rows={products.map((p) => ({ key: p.key, label: p.name, n: p.revenue, note: `${num(p.units)} sold` }))} />
      ) : <Box title="Best sellers"><Unavailable /></Box>}
      {dealers ? (
        <Ranked title={`Top dealers, last ${DAYS} days`} unit="Sales" format={dollars} empty="No sales in this period."
          rows={dealers.map((d) => ({ key: d.id, label: d.dealer, n: d.revenue, href: `/admin/orders?q=${encodeURIComponent(d.email)}`, note: `${num(d.orders)} order${d.orders === 1 ? "" : "s"}` }))} />
      ) : <Box title="Top dealers"><Unavailable /></Box>}
    </div>
  );
}
