import Link from "next/link";
import { and, count, eq, gt } from "drizzle-orm";
import { db, emailLog } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";

/** Failed emails in the last week, shown as a warning so problems don't go unnoticed. */
async function recentEmailFailures(): Promise<number> {
  try {
    const since = new Date(Date.now() - 7 * 864e5);
    const [row] = await db().select({ n: count() }).from(emailLog).where(and(eq(emailLog.status, "failed"), gt(emailLog.createdAt, since)));
    return row?.n ?? 0;
  } catch {
    return 0; // A nice-to-have; never break the admin area over it.
  }
}

/** Admin pages. Moving between them is done from the admin bar (src/components/admin-bar.tsx). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const seesEmails = can(admin, "emails.view");
  const failures = seesEmails ? await recentEmailFailures() : 0;
  return (
    <div className="space-y-6">
      {seesEmails && failures > 0 && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {failures} email{failures === 1 ? "" : "s"} failed to send in the last 7 days.{" "}
          <Link href="/admin/emails?status=failed" className="font-medium underline">Review and retry</Link>
        </p>
      )}
      {children}
    </div>
  );
}
