import Link from "next/link";
import { desc, ilike, or } from "drizzle-orm";
import { db, errorLog } from "@/lib/db";
import { requireCapability } from "@/lib/auth/session";

/** `%` and `_` typed in the search box mean themselves, not wildcards. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

export default async function ErrorLogPage({ searchParams }: PageProps<"/admin/settings/errors">) {
  await requireCapability("logs.view");
  const { q: rawQ } = await searchParams;
  const q = (typeof rawQ === "string" ? rawQ : "").trim().slice(0, 200);

  const rows = await db()
    .select()
    .from(errorLog)
    .where(q ? or(ilike(errorLog.ref, like(q)), ilike(errorLog.scope, like(q)), ilike(errorLog.message, like(q))) : undefined)
    .orderBy(desc(errorLog.createdAt))
    .limit(200);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Error log</h1>
          <p className="text-sm text-muted">
            The last 200 unexpected server errors, newest first. When someone quotes a reference code (like 7KQ2-M9XD), search for it here.
            Kept for 90 days.
          </p>
        </div>
        <form className="flex gap-2 text-sm" role="search">
          <input type="search" name="q" defaultValue={q} placeholder="Reference, place or message" aria-label="Search errors" className="input w-64" />
          <button className="btn">Search</button>
          {q && <Link href="/admin/settings/errors" className="btn-ghost">Clear</Link>}
        </form>
      </div>

      {!rows.length && <p className="text-muted">{q ? "No errors match that search." : "No errors logged. 🎉"}</p>}

      {!!rows.length && (
        <div className="card divide-y divide-line p-0 text-sm">
          {rows.map((r) => (
            <details key={r.id} className="group">
              <summary className="grid cursor-pointer list-none grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 px-4 py-3 hover:bg-panel sm:grid-cols-[11rem_7rem_1fr]">
                <span className="whitespace-nowrap text-muted">{r.createdAt.toLocaleString()}</span>
                <span className="font-mono text-xs leading-5">{r.ref ?? "—"}</span>
                <span className="col-span-2 min-w-0 sm:col-span-1">
                  <span className="flex items-start gap-1.5">
                    <span className="icon-[lucide--chevron-right] mt-0.5 h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block break-words text-red-700 dark:text-red-400">{r.message}</span>
                      <span className="block text-xs text-muted">{r.scope}</span>
                    </span>
                  </span>
                </span>
              </summary>
              <div className="space-y-3 bg-panel px-4 py-3">
                {r.details && (
                  <div>
                    <p className="text-xs font-medium text-muted">Details</p>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(r.details, null, 2)}</pre>
                  </div>
                )}
                <div>
                  <p className="text-xs font-medium text-muted">Stack trace</p>
                  <pre className="mt-1 max-h-96 overflow-auto text-xs">{r.stack ?? "(none recorded)"}</pre>
                </div>
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
