import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { getAdminDashboard } from "@/lib/admin-dashboard";
import { storeName } from "@/lib/woo/stores";
import { AdminBarPurge } from "@/components/admin-bar-purge";

export const metadata = { title: "Admin" };

/**
 * The admin home page: a summary of what needs attention, then every admin area this role
 * can use. The sidebar comes from the admin layout.
 */
export default async function AdminHomePage() {
  const admin = await requireAdmin();
  const { everyBrand, brand, pending, dealers, ordersWeek, needAttention, failedEmails, storesNeedingLook, toApprove, areas: myAreas } = await getAdminDashboard(admin);

  return (
      <div className="max-w-4xl space-y-8">
        <section id="overview" className="scroll-mt-24 space-y-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
            <p className="text-sm text-muted">Welcome back, {admin.name.split(/\s+/)[0]}. {everyBrand ? "Across all brands." : `For ${storeName(brand)}.`}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {can(admin, "orders.approve") && <Stat href="/admin/orders?tab=approvals" label="Orders to approve" value={toApprove} alert={toApprove > 0} icon="icon-[lucide--clipboard-check]" />}
            {can(admin, "requests.manage") && <Stat href="/admin/dealers?tab=requests" label="Pending requests" value={pending} alert={pending > 0} icon="icon-[lucide--user-plus]" />}
            <Stat href="/admin/orders" label="Orders this week" value={ordersWeek} icon="icon-[lucide--shopping-bag]" />
            <Stat href="/admin/orders?status=failed" label="Orders needing attention" value={needAttention} alert={needAttention > 0} icon="icon-[lucide--triangle-alert]" />
            {can(admin, "emails.view") ? (
              <Stat href="/admin/settings/emails?status=failed" label="Failed emails (7 days)" value={failedEmails} alert={failedEmails > 0} icon="icon-[lucide--mail-x]" />
            ) : (
              <Stat href="/admin/dealers" label="Active dealers" value={dealers} icon="icon-[lucide--users]" />
            )}
          </div>
          {storesNeedingLook.length > 0 && (
            <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="icon-[lucide--refresh-cw] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Stock sync needs a look for {storesNeedingLook.map((s) => s.name).join(", ")}.{" "}
                <Link href="/admin/settings/sync" className="font-medium underline">Open Store sync</Link>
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
                    ["/studio/intent/create/type=page/", "New page"],
                    ["/studio/intent/create/type=announcement/", "New announcement"],
                    ["/studio/structure/promotion;new", "New promotion"],
                    ["/studio/structure/discountCode;new", "New discount code"],
                  ].map(([href, label]) => (
                    <a key={href} href={href} target="_blank" className="btn-ghost">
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
