import { eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { isPendingDealer } from "@/lib/auth/roles";
import { docsForUsers, licenseDocUrl, LICENSE_DOC_LABEL } from "@/lib/license-docs";

const fmt = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "no date");
const expired = (iso: string | null) => Boolean(iso && iso < new Date().toISOString().slice(0, 10));

/** Is this order's dealer still pending approval? (Approving the order approves them.) */
export async function dealerIsPending(userId: string): Promise<boolean> {
  const [u] = await db().select({ role: users.role, approvedBy: users.approvedBy }).from(users).where(eq(users.id, userId));
  return Boolean(u && isPendingDealer(u));
}

/**
 * On a pending dealer's held order: the licenses they sent, to check before approving. Shows
 * nothing for an approved dealer.
 */
export async function NewDealerCheck({ userId }: { userId: string }) {
  const [u] = await db().select().from(users).where(eq(users.id, userId));
  if (!u || !isPendingDealer(u)) return null;
  const docs = await docsForUsers([u.id]);
  return (
    <div className="space-y-2 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-950">
      <p className="flex items-center gap-2 font-semibold">
        <span className="icon-[lucide--user-plus] h-4 w-4" aria-hidden="true" /> New dealer, not yet approved
      </p>
      <p>Check their licenses. Approving this order also approves {u.company ?? u.name} as a dealer and marks their SOT verified.</p>
      <ul className="grid gap-1 sm:grid-cols-2">
        <li>
          FFL <strong>{u.fflNumber ?? "none"}</strong> · expires {fmt(u.fflExpires)}
          {expired(u.fflExpires) && <span className="ml-1 font-semibold text-red-700">(expired)</span>}
        </li>
        <li>
          SOT expires {fmt(u.sotExpires)}
          {expired(u.sotExpires) && <span className="ml-1 font-semibold text-red-700">(expired)</span>}
        </li>
      </ul>
      {docs.length > 0 ? (
        <p className="flex flex-wrap gap-3">
          {docs.map((d) => (
            <a key={d.id} href={licenseDocUrl(d.id)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
              <span className="icon-[lucide--file-text] h-4 w-4" aria-hidden="true" /> {LICENSE_DOC_LABEL[d.kind]} copy
            </a>
          ))}
        </p>
      ) : (
        <p className="text-amber-800">No license copies on file.</p>
      )}
    </div>
  );
}
