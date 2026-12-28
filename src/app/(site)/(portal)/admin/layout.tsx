import { cookies } from "next/headers";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";
import { roleLabel } from "@/lib/auth/roles";
import { getAdminDashboard } from "@/lib/admin-dashboard";
import { storeName } from "@/lib/woo/stores";
import { AdminShell } from "@/components/admin-shell";

/**
 * Every admin page: the WordPress-style menu with what this role can use (src/lib/admin-menu.ts)
 * and counts that need attention. The portal's header and footer stay away here (PortalChrome).
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const [{ menu, everyBrand, failedEmails }, jar] = await Promise.all([getAdminDashboard(admin), cookies()]);
  const role = `${roleLabel(admin.role)}${!everyBrand && admin.brandSlug ? ` · ${storeName(admin.brandSlug)}` : ""}`;

  return (
    <AdminShell items={menu} role={role} startFolded={jar.get("admin-menu")?.value === "folded"}>
      {failedEmails > 0 && (
        <p className="rounded border border-l-4 border-line border-l-red-600 bg-surface px-3 py-2 text-sm">
          {failedEmails} email{failedEmails === 1 ? "" : "s"} failed to send in the last 7 days.{" "}
          <Link href="/admin/settings/emails?status=failed" className="font-medium text-accent hover:underline">Review and retry</Link>
        </p>
      )}
      {children}
    </AdminShell>
  );
}
