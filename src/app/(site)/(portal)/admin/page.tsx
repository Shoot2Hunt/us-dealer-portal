import { Suspense } from "react";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { getAdminDashboard } from "@/lib/admin-dashboard";
import { Box } from "./_ui/page-head";
import { ActivitySection, SectionLoading, StatsSection } from "./dashboard-sections";

export const metadata = { title: "Dashboard · Admin" };

/** The admin home page: what needs attention, the numbers, and shortcuts to the common jobs. */
export default async function AdminHomePage() {
  const admin = await requireAdmin();
  const d = await getAdminDashboard(admin);
  const many = (n: number, one: string, more: string) => `${n.toLocaleString()} ${n === 1 ? one : more}`;

  const todo = [
    { n: d.toApprove, text: many(d.toApprove, "order to approve", "orders to approve"), href: "/admin/orders?tab=approvals", icon: "icon-[lucide--clipboard-check]" },
    { n: d.needAttention, text: many(d.needAttention, "order needs attention", "orders need attention"), href: "/admin/orders?status=failed", icon: "icon-[lucide--triangle-alert]" },
    { n: d.pending, text: many(d.pending, "access request waiting", "access requests waiting"), href: "/admin/dealers?tab=requests", icon: "icon-[lucide--user-plus]" },
    { n: d.newMessages, text: many(d.newMessages, "new message", "new messages"), href: "/admin/messages?view=new", icon: "icon-[lucide--inbox]" },
    { n: d.newProducts, text: many(d.newProducts, "new product to review", "new products to review"), href: "/admin/products", icon: "icon-[lucide--package-check]" },
    { n: d.failedEmails, text: `${many(d.failedEmails, "email", "emails")} failed to send`, href: "/admin/settings/emails?status=failed", icon: "icon-[lucide--mail-x]" },
    { n: d.storesNeedingLook.length, text: `Stock sync needs a look: ${d.storesNeedingLook.map((s) => s.name).join(", ")}`, href: "/admin/settings/sync", icon: "icon-[lucide--refresh-cw]" },
  ].filter((t) => t.n > 0);

  const actions = [
    { label: "New promotion", href: "/admin/promotions/new", icon: "icon-[lucide--badge-percent]", cap: "content.edit" },
    { label: "New discount code", href: "/admin/discount-codes/new", icon: "icon-[lucide--ticket-percent]", cap: "content.edit" },
    { label: "Set a dealer price", href: "/admin/product-settings/new", icon: "icon-[lucide--tag]", cap: "content.edit" },
    { label: "Email dealers", href: "/admin/email-dealers", icon: "icon-[lucide--megaphone]", cap: "dealers.email" },
  ] as const;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Box title="Needs attention">
          {todo.length ? (
            <ul className="-my-2 divide-y divide-line text-sm">
              {todo.map((t) => (
                <li key={t.href}>
                  <Link href={t.href} className="flex items-center gap-3 py-2.5 text-accent hover:underline">
                    <span className={`${t.icon} h-4 w-4 shrink-0`} aria-hidden="true" /> {t.text}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted"><span className="icon-[lucide--circle-check] h-4 w-4 text-green-700" aria-hidden="true" /> Nothing is waiting on you.</p>
          )}
        </Box>
        <div className="space-y-5">
          <Box title="At a glance">
            <dl className="grid grid-cols-2 gap-4">
              {[
                { label: "Orders this week", n: d.ordersWeek, href: "/admin/orders" },
                { label: "Active dealers", n: d.dealers, href: "/admin/dealers" },
              ].map((s) => (
                <div key={s.label} className="flex flex-col-reverse">
                  <dt className="text-sm text-muted">{s.label}</dt>
                  <dd className="font-display text-3xl font-bold tabular-nums"><Link href={s.href} className="hover:text-accent">{s.n.toLocaleString()}</Link></dd>
                </div>
              ))}
            </dl>
          </Box>
          {can(admin, "content.edit") && (
            <Box title="Quick actions">
              <ul className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                {actions.filter((a) => can(admin, a.cap)).map((a) => (
                  <li key={a.href}>
                    <Link href={a.href} className="flex items-center gap-2 text-accent hover:underline"><span className={`${a.icon} h-4 w-4 shrink-0`} aria-hidden="true" /> {a.label}</Link>
                  </li>
                ))}
              </ul>
            </Box>
          )}
        </div>
      </div>
      {/* Heavier queries: each part appears when it's ready, without holding up the to-do list. */}
      {can(admin, "orders.view") && (
        <>
          <Suspense fallback={<SectionLoading label="Loading analytics…" />}><StatsSection admin={admin} /></Suspense>
          <Suspense fallback={<SectionLoading label="Loading orders…" />}><ActivitySection admin={admin} /></Suspense>
        </>
      )}
    </div>
  );
}
