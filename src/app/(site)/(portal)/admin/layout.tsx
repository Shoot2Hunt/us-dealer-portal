import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { can, roleLabel } from "@/lib/auth/roles";
import { getAdminDashboard } from "@/lib/admin-dashboard";
import { storeName } from "@/lib/woo/stores";
import { NavLink } from "@/components/nav-link";

const item =
  "flex items-center gap-2.5 rounded-md px-3 py-2 text-muted transition-colors hover:bg-panel hover:text-fg aria-[current=page]:bg-accent-soft aria-[current=page]:font-medium aria-[current=page]:text-accent-dark";

/**
 * Every admin page: a sidebar (like the Account page) with the admin home and each area this
 * role can use (src/lib/auth/roles.ts), with counts that need attention. Content on the right.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const { areas, everyBrand, failedEmails } = await getAdminDashboard(admin);

  return (
    <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <p className="font-display text-2xl font-semibold tracking-tight">Admin</p>
        <p className="mt-1 text-xs text-muted">
          {roleLabel(admin.role)}
          {!everyBrand && admin.brandSlug && ` · ${storeName(admin.brandSlug)}`}
        </p>
        <nav aria-label="Admin" className="mt-4 flex flex-wrap gap-1 text-sm lg:flex-col">
          <NavLink href="/admin" exact className={item}>
            <span className="icon-[lucide--layout-dashboard] h-4 w-4 shrink-0" aria-hidden="true" /> Admin home
          </NavLink>
          {areas.map((a) => (
            <NavLink key={a.href} href={a.href} className={item}>
              <span className={`${a.icon} h-4 w-4 shrink-0`} aria-hidden="true" />
              <span className="flex-1">{a.title}</span>
              {a.alert && !!a.count && (
                <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold leading-4 text-white" aria-label={`${a.count} ${a.countLabel}`}>
                  {a.count > 99 ? "99+" : a.count}
                </span>
              )}
            </NavLink>
          ))}
          {can(admin, "content.edit") && (
            <>
              <span className="my-1 hidden border-t border-line lg:block" aria-hidden="true" />
              <a href="/studio" target="_blank" className={item}>
                <span className="icon-[lucide--pencil-ruler] h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">Sanity Studio</span>
                <span className="icon-[lucide--external-link] h-3.5 w-3.5 opacity-50" aria-hidden="true" />
              </a>
            </>
          )}
        </nav>
      </aside>

      <div className="min-w-0 space-y-6">
        {failedEmails > 0 && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {failedEmails} email{failedEmails === 1 ? "" : "s"} failed to send in the last 7 days.{" "}
            <Link href="/admin/settings/emails?status=failed" className="font-medium underline">Review and retry</Link>
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
