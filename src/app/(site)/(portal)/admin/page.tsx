import Link from "next/link";
import { and, count, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import { accessRequests, db, emailLog, orders, storeOrders, syncState, users, type User } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { allBrands, can, roleLabel, type Capability } from "@/lib/auth/roles";
import { getStore, STORES, storeName } from "@/lib/woo/stores";
import { AdminBarPurge } from "@/components/admin-bar-purge";

export const metadata = { title: "Admin" };

/** A store counts as needing a look if its last sync errored or nothing came in for this long. */
const STALE_MINUTES = 30;

type Area = { href: string; title: string; description: string; icon: string; cap: Capability; count?: number; countLabel?: string; alert?: boolean };

/** Never break the dashboard over a number. */
const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
const n = (rows: { n: number }[]) => rows[0]?.n ?? 0;

/**
 * The admin home page: a summary of what needs attention, then every admin area this role
 * can use (src/lib/auth/roles.ts). Laid out like the Account page: menu on the left.
 */
/** The dashboard's numbers, scoped to what this admin can see. */
async function dashboardData(admin: User) {
  const everyBrand = allBrands(admin);
  const brand = admin.brandSlug ?? "__none__";
  // Brand admins only count orders that include their brand.
  const myOrders: SQL | undefined = everyBrand
    ? undefined
    : sql`exists (select 1 from ${storeOrders} where ${storeOrders.orderId} = ${orders.id} and ${storeOrders.store} = ${brand})`;
  const weekAgo = new Date(Date.now() - 7 * 864e5);

  const [pending, dealers, ordersWeek, needAttention, failedEmails, syncRows] = await Promise.all([
    can(admin, "requests.manage")
      ? safe(db().select({ n: count() }).from(accessRequests).where(and(eq(accessRequests.status, "pending"), everyBrand ? undefined : eq(accessRequests.brandSlug, brand))).then(n), 0)
      : 0,
    safe(db().select({ n: count() }).from(users).where(and(eq(users.role, "dealer"), eq(users.status, "active"))).then(n), 0),
    safe(db().select({ n: count() }).from(orders).where(and(gt(orders.createdAt, weekAgo), myOrders)).then(n), 0),
    safe(db().select({ n: count() }).from(orders).where(and(inArray(orders.status, ["payment_problem", "failed"]), myOrders)).then(n), 0),
    can(admin, "emails.view")
      ? safe(db().select({ n: count() }).from(emailLog).where(and(eq(emailLog.status, "failed"), gt(emailLog.createdAt, weekAgo))).then(n), 0)
      : 0,
    can(admin, "stores.sync") ? safe(db().select().from(syncState), []) : [],
  ]);

  const staleBefore = new Date(Date.now() - STALE_MINUTES * 60_000);
  const storesNeedingLook = can(admin, "stores.sync")
    ? STORES.filter((s) => {
        if (!getStore(s.key).url) return false; // not connected here
        const st = syncRows.find((r) => r.store === s.key);
        const last = [st?.lastSyncedAt, st?.lastWebhookAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0];
        return Boolean(st?.lastError) || !last || last < staleBefore;
      })
    : [];

  return { everyBrand, brand, pending, dealers, ordersWeek, needAttention, failedEmails, storesNeedingLook };
}

export default async function AdminHomePage() {
  const admin = await requireAdmin();
  const { everyBrand, brand, pending, dealers, ordersWeek, needAttention, failedEmails, storesNeedingLook } = await dashboardData(admin);

  const areas: Area[] = [
    { href: "/admin/requests", title: "Access requests", description: "Verify FFL/SOT and approve or deny new dealers.", icon: "icon-[lucide--user-plus]", cap: "requests.manage", count: pending, countLabel: "pending", alert: pending > 0 },
    { href: "/admin/dealers", title: "Dealers & admins", description: "Dealer licences, brands, terms and status. Add and manage admins.", icon: "icon-[lucide--users]", cap: "dealers.view", count: dealers, countLabel: "active dealers" },
    { href: "/admin/orders", title: "Orders", description: "Search, filter and manage orders, payments and shipping.", icon: "icon-[lucide--receipt-text]", cap: "orders.view", count: needAttention, countLabel: "need attention", alert: needAttention > 0 },
    { href: "/admin/payments", title: "Payments", description: "Authorize.net connection and payment setup.", icon: "icon-[lucide--credit-card]", cap: "payments.view" },
    { href: "/admin/sync", title: "Store sync", description: "Stock sync health for each brand store, and full syncs.", icon: "icon-[lucide--refresh-cw]", cap: "stores.sync", count: storesNeedingLook.length, countLabel: storesNeedingLook.length === 1 ? "store needs a look" : "stores need a look", alert: storesNeedingLook.length > 0 },
    { href: "/admin/emails", title: "Email log", description: "Every email the portal sent, with failures to retry.", icon: "icon-[lucide--mail]", cap: "emails.view", count: failedEmails, countLabel: "failed this week", alert: failedEmails > 0 },
  ];
  const myAreas = areas.filter((a) => can(admin, a.cap));

  const sections = [
    ["overview", "Overview"],
    ["manage", "Manage"],
    ...(can(admin, "content.edit") || can(admin, "cache.purge") ? ([["content", "Content & tools"]] as const) : []),
  ] as const;

  return (
    <div className="grid gap-8 lg:grid-cols-[200px_1fr]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="mt-1 text-xs text-muted">
          {roleLabel(admin.role)}
          {!everyBrand && admin.brandSlug && ` · ${storeName(admin.brandSlug)}`}
        </p>
        <nav className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm lg:flex-col">
          {sections.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-muted hover:text-accent">{label}</a>
          ))}
          <span className="my-1 hidden border-t border-line lg:block" aria-hidden="true" />
          {myAreas.map((a) => (
            <Link key={a.href} href={a.href} className="inline-flex items-center gap-1.5 text-muted hover:text-accent">
              {a.title}
              {a.alert && <span className="h-1.5 w-1.5 rounded-full bg-red-600" aria-label="needs attention" />}
            </Link>
          ))}
        </nav>
      </aside>

      <div className="max-w-4xl space-y-8">
        <section id="overview" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Overview</h2>
            <p className="text-sm text-muted">Welcome back, {admin.name.split(/\s+/)[0]}. {everyBrand ? "Across all brands." : `For ${storeName(brand)}.`}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {can(admin, "requests.manage") && <Stat href="/admin/requests" label="Pending requests" value={pending} alert={pending > 0} icon="icon-[lucide--user-plus]" />}
            <Stat href="/admin/orders" label="Orders this week" value={ordersWeek} icon="icon-[lucide--shopping-bag]" />
            <Stat href="/admin/orders?status=payment_problem" label="Orders needing attention" value={needAttention} alert={needAttention > 0} icon="icon-[lucide--triangle-alert]" />
            {can(admin, "emails.view") ? (
              <Stat href="/admin/emails?status=failed" label="Failed emails (7 days)" value={failedEmails} alert={failedEmails > 0} icon="icon-[lucide--mail-x]" />
            ) : (
              <Stat href="/admin/dealers" label="Active dealers" value={dealers} icon="icon-[lucide--users]" />
            )}
          </div>
          {storesNeedingLook.length > 0 && (
            <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="icon-[lucide--refresh-cw] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Stock sync needs a look for {storesNeedingLook.map((s) => s.name).join(", ")}.{" "}
                <Link href="/admin/sync" className="font-medium underline">Open Store sync</Link>
              </span>
            </p>
          )}
        </section>

        <section id="manage" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Manage</h2>
            <p className="text-sm text-muted">Everything your role can use. The admin bar at the top of every page has the same shortcuts.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {myAreas.map((a) => (
              <li key={a.href}>
                <Link href={a.href} className="card group flex h-full items-start gap-4 transition hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-md">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent transition-colors group-hover:bg-accent group-hover:text-white">
                    <span className={`${a.icon} h-5 w-5`} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-semibold">
                      {a.title}
                      <span className="icon-[lucide--arrow-right] h-4 w-4 text-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden="true" />
                    </span>
                    <span className="mt-0.5 block text-sm text-muted">{a.description}</span>
                    {a.count !== undefined && (
                      <span className={`badge mt-2 ${a.alert ? "bg-red-100 text-red-800" : "bg-panel text-muted"}`}>
                        {a.count.toLocaleString()} {a.countLabel}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {(can(admin, "content.edit") || can(admin, "cache.purge")) && (
          <section id="content" className="scroll-mt-24 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Content &amp; tools</h2>
              <p className="text-sm text-muted">Pages, prices, promotions and settings are edited in Sanity Studio, which opens in a new tab.</p>
            </div>
            <div className="card space-y-4 text-sm">
              {can(admin, "content.edit") && (
                <div className="flex flex-wrap gap-2">
                  <a href="/studio" target="_blank" className="btn-accent">
                    <span className="icon-[lucide--pencil-ruler] h-4 w-4" aria-hidden="true" /> Open Sanity Studio
                  </a>
                  {[
                    ["page", "New page"],
                    ["announcement", "New announcement"],
                    ["promotion", "New promotion"],
                    ["discountCode", "New discount code"],
                  ].map(([type, label]) => (
                    <a key={type} href={`/studio/intent/create/type=${type}/`} target="_blank" className="btn-ghost">
                      <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> {label}
                    </a>
                  ))}
                </div>
              )}
              {can(admin, "cache.purge") && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <div>
                    <p className="font-medium">Purge cache</p>
                    <p className="text-xs text-muted">If a Studio change still looks out of date after a minute, this rebuilds every page with fresh content.</p>
                  </div>
                  <AdminBarPurge className="btn-ghost" iconClass="h-4 w-4" showLabel />
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Stat({ href, label, value, icon, alert = false }: { href: string; label: string; value: number; icon: string; alert?: boolean }) {
  return (
    <Link href={href} className={`card group block transition hover:-translate-y-0.5 hover:shadow-md ${alert ? "border-red-200 bg-red-50/60" : ""}`}>
      <span className="flex items-center justify-between text-xs text-muted">
        {label}
        <span className={`${icon} h-4 w-4 ${alert ? "text-red-600" : "text-accent"}`} aria-hidden="true" />
      </span>
      <span className={`mt-1 block font-display text-3xl font-bold tabular-nums ${alert ? "text-red-700" : ""}`}>{value.toLocaleString()}</span>
    </Link>
  );
}
