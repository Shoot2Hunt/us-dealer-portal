import { and, desc, eq, inArray } from "drizzle-orm";
import { accessRequests, db, users } from "@/lib/db";
import { isPendingDealer, roleLabel } from "@/lib/auth/roles";
import { PendingButton } from "@/components/pending-button";
import { requireAdmin } from "@/lib/auth/session";
import { docsForRequests } from "@/lib/license-docs";
import { storeName } from "@/lib/woo/stores";
import { LicenseDocPreview } from "@/components/license-doc-preview";
import { approveRequest, changeRequestEmail, denyRequest } from "../actions";
import { AUTO_DEBIT_METHODS, isAutoDebitMethod, NET30_DAYS } from "@/lib/payment-terms";

export default async function AdminRequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  const [admin, sp] = await Promise.all([requireAdmin(), searchParams]);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const done = one(sp.done);
  const problem = one(sp.problem);
  const mine = admin.role === "brand_admin" && admin.brandSlug ? eq(accessRequests.brandSlug, admin.brandSlug) : undefined;
  const pending = await db().select().from(accessRequests).where(and(eq(accessRequests.status, "pending"), mine)).orderBy(desc(accessRequests.createdAt));
  // Only requests this admin can already see, so brand admins never get another brand's files.
  const [docs, accounts] = await Promise.all([
    docsForRequests(pending.map((r) => r.id)),
    pending.length
      ? db().select({ email: users.email, role: users.role, status: users.status, approvedBy: users.approvedBy, passwordHash: users.passwordHash }).from(users).where(inArray(users.email, pending.map((r) => r.email)))
      : [],
  ]);
  // Requests whose email already has an account: admins can't be approved, dealers get updated.
  const accountFor = new Map(accounts.map((a) => [a.email, a]));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Access requests</h1>
      {(done || problem) && (
        <p
          role="status"
          className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${problem ? "border-amber-300 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-900"}`}
        >
          <span className={`${problem ? "icon-[lucide--triangle-alert]" : "icon-[lucide--check]"} mt-0.5 h-4 w-4 shrink-0`} aria-hidden="true" />
          {problem ?? done}
        </p>
      )}
      {!pending.length && <p className="text-muted">No pending requests.</p>}
      {pending.map((r) => {
        const account = accountFor.get(r.email);
        const isAdminEmail = !!account && account.role !== "dealer";
        return (
        <div key={r.id} className="card grid gap-4 md:grid-cols-[1fr_auto]">
          <div className="space-y-1 text-sm">
            <p className="text-base font-semibold">{r.company}</p>
            <p>{r.name} · {r.email}{r.phone && ` · ${r.phone}`}</p>
            <details className="text-sm" open={isAdminEmail}>
              <summary className="w-fit cursor-pointer text-accent hover:underline">Change email</summary>
              <form action={changeRequestEmail} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="id" value={r.id} />
                <input
                  type="email"
                  name="email"
                  required
                  maxLength={200}
                  autoComplete="off"
                  defaultValue={isAdminEmail ? "" : r.email}
                  placeholder="new@example.com"
                  aria-label={`New email for ${r.company}`}
                  className="input max-w-64"
                />
                <PendingButton className="btn-ghost" pendingText="Saving…">Save email</PendingButton>
              </form>
            </details>
            <p className="text-muted">Via {storeName(r.brandSlug)} · {r.createdAt.toLocaleDateString()}</p>
            <p>FFL <strong>{r.fflNumber}</strong>{r.fflExpires && ` (expires ${r.fflExpires})`}</p>
            <p>
              SOT:{" "}
              {r.hasSot ? (
                <>
                  <strong>{r.sotNumber ?? "number not given"}</strong>
                  {r.sotExpires && ` (expires ${r.sotExpires})`}
                </>
              ) : (
                "none given"
              )}
            </p>
            <p>
              Payment: <strong>{isAutoDebitMethod(r.autoDebitMethod) ? AUTO_DEBIT_METHODS[r.autoDebitMethod] : "not given"}</strong> on file
              {r.autoDebitAgreedAt ? " · agreed to auto-debit on ship date" : ""}
            </p>
            {r.net30Requested && (
              <p className="flex items-start gap-2 rounded-md bg-sky-50 p-2 text-sky-900">
                <span className="icon-[lucide--file-signature] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong>Net {NET30_DAYS} requested.</strong> Agreement{r.net30AgreementVersion ? ` (v${r.net30AgreementVersion})` : ""} signed by <strong>{r.net30SignedName}</strong>{r.net30SignerTitle ? `, ${r.net30SignerTitle},` : ""} on {r.createdAt.toLocaleDateString()}.
                  To approve, set their Net terms to {NET30_DAYS} in Dealers.
                </span>
              </p>
            )}
            {r.message && <p className="rounded bg-panel p-2">{r.message}</p>}
            {isAdminEmail && (
              <p className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-900">
                <span className="icon-[lucide--shield-alert] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  This email already belongs to a <strong>{roleLabel(account.role)}</strong> account, so it can&apos;t be approved as a
                  dealer. Change the email to the dealer&apos;s own address, or deny the request.
                </span>
              </p>
            )}
            {account && isPendingDealer(account) ? (
              <p className="flex items-start gap-2 rounded-md bg-violet-50 p-2 text-violet-900">
                <span className="icon-[lucide--user-plus] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Signed up{account.passwordHash ? " and can order" : " (hasn't set a password yet)"}. Any orders they place wait in Order approvals.
                  Approving here approves their account; approving their first order does too. Denying closes the account and rejects their held orders.
                </span>
              </p>
            ) : account?.role === "dealer" && (
              <p className="flex items-start gap-2 rounded-md bg-panel p-2 text-muted">
                <span className="icon-[lucide--info] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  This email already has a dealer account{account.status === "suspended" ? " (suspended)" : ""}. Approving updates its
                  licence details, makes it active and emails a new set-password link.
                </span>
              </p>
            )}
            <div className="pt-2">
              <LicenseDocPreview docs={docs.filter((d) => d.accessRequestId === r.id)} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <form action={approveRequest} className="space-y-2 rounded-md border border-line p-3 text-sm">
              <input type="hidden" name="id" value={r.id} />
              <label className="flex items-center gap-2"><input type="checkbox" name="sotVerified" /> SOT verified</label>
              <label className="block">SOT expires <input type="date" name="sotExpires" defaultValue={r.sotExpires ?? ""} className="input mt-1" /></label>
              <PendingButton className="btn w-full" pendingText="Approving…" disabled={isAdminEmail}>Verify FFL &amp; approve</PendingButton>
            </form>
            <form action={denyRequest} className="space-y-2 text-sm">
              <input type="hidden" name="id" value={r.id} />
              <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="notify" defaultChecked /> Email the dealer</label>
              <PendingButton className="btn-ghost w-full" pendingText="Denying…">Deny</PendingButton>
            </form>
          </div>
        </div>
        );
      })}
    </div>
  );
}
